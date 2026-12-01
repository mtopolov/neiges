"""Local development server.

Uses DATABASE_URL when it is set. Otherwise it starts a throwaway PostgreSQL
bundled with the `pgserver` package (data kept in ./.devdb), so no local
PostgreSQL install is needed:

    python3 -m venv .venv
    .venv/bin/pip install -r requirements-dev.txt
    .venv/bin/python dev.py
"""
import os
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent

if not os.environ.get("DATABASE_URL"):
    import pgserver

    server = pgserver.get_server(ROOT / ".devdb")
    os.environ["DATABASE_URL"] = server.get_uri()

os.environ.setdefault("ADMIN_KEY", "dev")

from app import app  # noqa: E402  (DATABASE_URL must be set before the import)

if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    print(f"Premières Neiges → http://127.0.0.1:{port}  (admin: /?admin={os.environ['ADMIN_KEY']})")
    app.run(host="127.0.0.1", port=port, threaded=True)
