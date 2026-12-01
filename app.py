"""Déjeuner du Vendredi · Premières Neiges — réservation de tables.

A small Flask + PostgreSQL app, without accounts or passwords.

Who can do what:
- Whoever creates a table receives a cookie. That browser can then edit the
  table: rename it, resize it, delete it, add guests and free seats.
- Everybody else can only fill a free seat by giving a first name.
- An optional ADMIN_KEY lets the organiser manage every table from a private
  link (/#admin=<key>), e.g. when a table's creator has lost their cookie.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import secrets
import threading
import time

import psycopg
from flask import Flask, Response, jsonify, request
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool
from werkzeug.exceptions import HTTPException

MIN_SEATS = 2
MAX_SEATS = 20
NAME_MAX = 40
MAX_TABLES = 200
STATE_TTL = 1.0  # seconds a computed state may be reused between polls

OWNER_COOKIE = "pn_owner"
OWNER_COOKIE_MAX_AGE = 90 * 24 * 3600  # survives closing the browser

DATABASE_URL = os.environ.get("DATABASE_URL", "")
ADMIN_KEY = os.environ.get("ADMIN_KEY", "")

SCHEMA = [
    """
    CREATE TABLE IF NOT EXISTS lunch_tables (
        id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        reservation_name TEXT NOT NULL
                         CHECK (char_length(reservation_name) BETWEEN 1 AND 40),
        capacity         SMALLINT NOT NULL CHECK (capacity BETWEEN 2 AND 20),
        owner_hash       TEXT NOT NULL,
        created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS seats (
        id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        table_id   BIGINT NOT NULL REFERENCES lunch_tables(id) ON DELETE CASCADE,
        guest_name TEXT CHECK (guest_name IS NULL
                               OR char_length(guest_name) BETWEEN 1 AND 40),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    "CREATE INDEX IF NOT EXISTS seats_table_id_idx ON seats (table_id)",
]

STATE_SQL = """
    SELECT t.id, t.reservation_name AS name, t.capacity, t.owner_hash,
           COALESCE(
               json_agg(json_build_object('id', s.id, 'name', s.guest_name)
                        ORDER BY s.created_at, s.id)
               FILTER (WHERE s.id IS NOT NULL),
               '[]'::json
           ) AS seats
    FROM lunch_tables t
    LEFT JOIN seats s ON s.table_id = t.id
    GROUP BY t.id
    ORDER BY t.created_at, t.id
"""

app = Flask(__name__, static_folder="static", static_url_path="")
app.config["MAX_CONTENT_LENGTH"] = 16 * 1024
app.json.ensure_ascii = False


# ── Database ────────────────────────────────────────────────────────────────

_pool: ConnectionPool | None = None
_pool_lock = threading.Lock()


def pool() -> ConnectionPool:
    """Open the connection pool on first use and make sure the schema exists."""
    global _pool
    if _pool is None:
        with _pool_lock:
            if _pool is None:
                if not DATABASE_URL:
                    raise RuntimeError("DATABASE_URL is not set")
                candidate = ConnectionPool(
                    DATABASE_URL,
                    min_size=1,
                    max_size=int(os.environ.get("DB_POOL_MAX", "5")),
                    timeout=10,
                    kwargs={"row_factory": dict_row},
                    check=ConnectionPool.check_connection,
                    open=True,
                )
                try:
                    with candidate.connection() as conn:
                        # Serialise concurrent first boots (several workers).
                        conn.execute("SELECT pg_advisory_xact_lock(7421001)")
                        for statement in SCHEMA:
                            conn.execute(statement)
                except Exception:
                    candidate.close()
                    raise
                _pool = candidate
    return _pool


# ── Helpers ─────────────────────────────────────────────────────────────────


class ApiError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


def json_body() -> dict:
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError(400, "Requête invalide.")
    return data


_CONTROL = re.compile(r"[\x00-\x1f\x7f]")
_SPACES = re.compile(r"\s+")
_COOKIE_TOKEN = re.compile(r"^[A-Za-z0-9_-]{20,128}$")


def clean_name(value, *, required: bool = True, what: str = "un prénom"):
    """Trim and validate a display name. Returns None when empty and optional."""
    if value is None:
        value = ""
    if not isinstance(value, str):
        raise ApiError(400, "Requête invalide.")
    name = _SPACES.sub(" ", _CONTROL.sub(" ", value)).strip()
    if not name:
        if required:
            raise ApiError(400, f"Indiquez {what}.")
        return None
    if len(name) > NAME_MAX:
        raise ApiError(400, f"{NAME_MAX} caractères maximum.")
    return name


def clean_capacity(value) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ApiError(400, "Indiquez un nombre de places.")
    if not MIN_SEATS <= value <= MAX_SEATS:
        raise ApiError(400, f"Une table compte de {MIN_SEATS} à {MAX_SEATS} places.")
    return value


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def owner_token() -> str:
    """The creator cookie of this browser, or '' when it has none."""
    token = request.cookies.get(OWNER_COOKIE, "")
    return token if _COOKIE_TOKEN.match(token) else ""


def is_admin() -> bool:
    given = request.headers.get("X-Admin-Key", "")
    return bool(given and ADMIN_KEY) and hmac.compare_digest(
        given.encode(), ADMIN_KEY.encode()
    )


def can_manage(table_owner_hash: str) -> bool:
    """True for the browser that created the table, and for the organiser."""
    token = owner_token()
    if token and hmac.compare_digest(hash_token(token), table_owner_hash):
        return True
    return is_admin()


def is_https() -> bool:
    return request.headers.get("X-Forwarded-Proto", request.scheme) == "https"


_state = {"at": float("-inf"), "tables": None, "owners": {}, "writes": 0}
_state_lock = threading.Lock()


def invalidate_state() -> None:
    """Call after every write, so the next reader sees it at once."""
    with _state_lock:
        _state["writes"] += 1
        _state["at"] = float("-inf")


def current_state() -> tuple[bytes, dict]:
    """(tables as JSON bytes, {table id: owner hash}), shared by all visitors."""
    now = time.monotonic()
    with _state_lock:
        if now - _state["at"] < STATE_TTL:
            return _state["tables"], _state["owners"]
        writes_before = _state["writes"]
    with pool().connection() as conn:
        rows = conn.execute(STATE_SQL).fetchall()
    owners = {row["id"]: row.pop("owner_hash") for row in rows}
    tables = json.dumps(rows, ensure_ascii=False, separators=(",", ":")).encode()
    with _state_lock:
        # Keep this read only if nobody wrote while it was being fetched.
        if _state["writes"] == writes_before:
            _state.update(at=now, tables=tables, owners=owners)
    return tables, owners


# ── Errors and headers ──────────────────────────────────────────────────────


@app.errorhandler(ApiError)
def on_api_error(err: ApiError):
    return jsonify(error=err.message), err.status


@app.errorhandler(psycopg.Error)
def on_db_error(err: psycopg.Error):
    app.logger.exception("database error")
    return jsonify(error="Le service est momentanément indisponible. Réessayez."), 503


@app.errorhandler(HTTPException)
def on_http_error(err: HTTPException):
    if request.path.startswith("/api/"):
        messages = {404: "Introuvable.", 405: "Méthode non autorisée.",
                    413: "Requête trop volumineuse."}
        return jsonify(error=messages.get(err.code, "Requête invalide.")), err.code
    return err


@app.after_request
def security_headers(resp: Response):
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("Referrer-Policy", "same-origin")
    resp.headers.setdefault(
        "Content-Security-Policy",
        "default-src 'self'; img-src 'self' data:; object-src 'none'; "
        "base-uri 'none'; form-action 'self'",
    )
    # API answers are never stored; pages and assets are revalidated on each
    # visit, so a new deploy reaches everybody at once.
    resp.headers.setdefault(
        "Cache-Control", "no-store" if request.path.startswith("/api/") else "no-cache"
    )
    return resp


# ── Pages ───────────────────────────────────────────────────────────────────


@app.get("/")
def index():
    resp = app.send_static_file("index.html")
    resp.headers["Cache-Control"] = "no-cache"
    return resp


@app.get("/healthz")
def healthz():
    with pool().connection() as conn:
        conn.execute("SELECT 1")
    return "ok", 200, {"Content-Type": "text/plain; charset=utf-8"}


# ── API ─────────────────────────────────────────────────────────────────────


@app.get("/api/state")
def get_state():
    """Every table with its guests, plus the ids of the tables this browser created."""
    tables, owners = current_state()
    token = owner_token()
    mine = hash_token(token) if token else ""
    owned = [table_id for table_id, owner in owners.items()
             if mine and hmac.compare_digest(mine, owner)]
    body = b'{"tables":' + tables + b',"owned":' + json.dumps(owned).encode() + b"}"
    etag = '"' + hashlib.sha1(body).hexdigest()[:20] + '"'
    if request.headers.get("If-None-Match") == etag:
        resp = Response(status=304)
    else:
        resp = Response(body, mimetype="application/json")
    resp.headers["ETag"] = etag
    resp.headers["Cache-Control"] = "private, no-cache"
    return resp


@app.get("/api/admin")
def check_admin():
    if not is_admin():
        raise ApiError(403, "Clé d'organisation invalide.")
    return "", 204


@app.post("/api/tables")
def create_table():
    data = json_body()
    name = clean_name(data.get("name"), what="un nom de réservation")
    capacity = clean_capacity(data.get("capacity"))
    guests = data.get("guests", [])
    if not isinstance(guests, list):
        raise ApiError(400, "Requête invalide.")
    if len(guests) > capacity:
        raise ApiError(400, "Il y a plus de convives que de places à cette table.")
    guest_names = [clean_name(g, required=False) for g in guests]

    # One cookie per browser: it owns every table created from that browser.
    token = owner_token() or secrets.token_urlsafe(24)
    with pool().connection() as conn:
        count = conn.execute("SELECT count(*) AS n FROM lunch_tables").fetchone()["n"]
        if count >= MAX_TABLES:
            raise ApiError(409, "Le nombre maximal de tables est atteint.")
        table_id = conn.execute(
            "INSERT INTO lunch_tables (reservation_name, capacity, owner_hash) "
            "VALUES (%s, %s, %s) RETURNING id",
            (name, capacity, hash_token(token)),
        ).fetchone()["id"]
        for guest in guest_names:
            conn.execute(
                "INSERT INTO seats (table_id, guest_name) VALUES (%s, %s)",
                (table_id, guest),
            )
    invalidate_state()
    resp = jsonify(id=table_id)
    resp.status_code = 201
    resp.set_cookie(
        OWNER_COOKIE, token, max_age=OWNER_COOKIE_MAX_AGE, path="/",
        httponly=True, samesite="Lax", secure=is_https(),
    )
    return resp


@app.patch("/api/tables/<int:table_id>")
def update_table(table_id: int):
    data = json_body()
    with pool().connection() as conn:
        table = conn.execute(
            "SELECT owner_hash FROM lunch_tables WHERE id = %s FOR UPDATE", (table_id,)
        ).fetchone()
        if table is None:
            raise ApiError(404, "Cette table n'existe plus.")
        if not can_manage(table["owner_hash"]):
            raise ApiError(403, "Seule la personne qui a créé cette table peut la modifier.")
        if "name" in data:
            conn.execute(
                "UPDATE lunch_tables SET reservation_name = %s WHERE id = %s",
                (clean_name(data["name"], what="un nom de réservation"), table_id),
            )
        if "capacity" in data:
            capacity = clean_capacity(data["capacity"])
            taken = conn.execute(
                "SELECT count(*) AS n FROM seats WHERE table_id = %s", (table_id,)
            ).fetchone()["n"]
            if capacity < taken:
                raise ApiError(
                    409,
                    f"{taken} places sont déjà prises : libérez-en avant de réduire la table.",
                )
            conn.execute(
                "UPDATE lunch_tables SET capacity = %s WHERE id = %s", (capacity, table_id)
            )
    invalidate_state()
    return "", 204


@app.delete("/api/tables/<int:table_id>")
def delete_table(table_id: int):
    with pool().connection() as conn:
        table = conn.execute(
            "SELECT owner_hash FROM lunch_tables WHERE id = %s FOR UPDATE", (table_id,)
        ).fetchone()
        if table is None:
            raise ApiError(404, "Cette table n'existe plus.")
        if not can_manage(table["owner_hash"]):
            raise ApiError(403, "Seule la personne qui a créé cette table peut la supprimer.")
        conn.execute("DELETE FROM lunch_tables WHERE id = %s", (table_id,))
    invalidate_state()
    return "", 204


@app.post("/api/tables/<int:table_id>/seats")
def take_seat(table_id: int):
    """Open to everybody: fill one free seat. The creator may leave the name empty."""
    data = json_body()
    with pool().connection() as conn:
        # The row lock makes "count, then insert" safe when many people tap at once.
        table = conn.execute(
            "SELECT capacity, owner_hash FROM lunch_tables WHERE id = %s FOR UPDATE",
            (table_id,),
        ).fetchone()
        if table is None:
            raise ApiError(404, "Cette table n'existe plus.")
        name = clean_name(data.get("name"), required=not can_manage(table["owner_hash"]))
        taken = conn.execute(
            "SELECT count(*) AS n FROM seats WHERE table_id = %s", (table_id,)
        ).fetchone()["n"]
        if taken >= table["capacity"]:
            raise ApiError(409, "Cette table vient d'être complétée. Choisissez-en une autre.")
        seat_id = conn.execute(
            "INSERT INTO seats (table_id, guest_name) VALUES (%s, %s) RETURNING id",
            (table_id, name),
        ).fetchone()["id"]
    invalidate_state()
    return jsonify(id=seat_id), 201


@app.delete("/api/seats/<int:seat_id>")
def free_seat(seat_id: int):
    """Only the table's creator (or the organiser) can free a seat."""
    with pool().connection() as conn:
        seat = conn.execute(
            "SELECT t.owner_hash FROM seats s "
            "JOIN lunch_tables t ON t.id = s.table_id WHERE s.id = %s",
            (seat_id,),
        ).fetchone()
        if seat is None:
            raise ApiError(404, "Cette place est déjà libre.")
        if not can_manage(seat["owner_hash"]):
            raise ApiError(403, "Seule la personne qui a créé cette table peut libérer une place.")
        conn.execute("DELETE FROM seats WHERE id = %s", (seat_id,))
    invalidate_state()
    return "", 204


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "8000")), threaded=True)
