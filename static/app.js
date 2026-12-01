/* Déjeuner du Vendredi · Premières Neiges — client */
(() => {
  'use strict';

  const MIN_SEATS = 2;
  const MAX_SEATS = 20;
  const NAME_MAX = 40;
  const POLL_MS = 4000;

  const $ = (selector, root = document) => root.querySelector(selector);

  /* ── Small helpers ──────────────────────────────────────────────────── */

  const store = {
    read(key, fallback) {
      try {
        const value = JSON.parse(localStorage.getItem(key));
        return value ?? fallback;
      } catch {
        return fallback;
      }
    },
    write(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
    },
  };

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === false || value == null) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : value);
    }
    node.append(...children.flat().filter((child) => child != null && child !== false));
    return node;
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs, ...children) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs || {})) node.setAttribute(key, value);
    node.append(...children);
    return node;
  }
  const icon = (name) =>
    svg('svg', { class: 'icon', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('use', { href: `#i-${name}` }));

  const count = (n, one, many) => `${n} ${n > 1 ? many : one}`;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  /* ── Paillettes ─────────────────────────────────────────────────────── */
  // Sequins and star glints thrown from every click, and in larger handfuls
  // when an action succeeds. Drawn on one canvas above the page; the loop
  // only runs while something is in the air.

  const sparkle = (() => {
    const canvas = $('#sparkles');
    const context = canvas.getContext('2d');
    const COLORS = ['#ffc93f', '#ffc93f', '#ffe39a', '#f5a623', '#ffffff', '#a9d6ff', '#ffc2d6'];
    const MAX = 700;
    let width = 0, height = 0, pieces = [], frame = 0, last = 0;

    function resize() {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    }

    function throwOne(x, y, vx, vy, size, life) {
      if (pieces.length >= MAX) pieces.shift();
      pieces.push({
        x, y, vx, vy, size, life,
        age: 0,
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
        star: Math.random() < 0.4,
        tilt: Math.random() * Math.PI,
        spin: Math.random() * Math.PI * 2,
        spinSpeed: (Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() * 10),
      });
    }

    function star(radius) {
      context.beginPath();
      for (let i = 0; i < 8; i += 1) {
        const r = i % 2 ? radius * 0.3 : radius;
        const a = (i * Math.PI) / 4;
        context.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      context.closePath();
      context.fill();
    }

    function step(dt) {
      context.clearRect(0, 0, width, height);
      let kept = 0;
      for (const p of pieces) {
        p.age += dt;
        if (p.age >= p.life || p.y > height + 40) continue;
        pieces[kept] = p;
        kept += 1;
        p.vx *= 1 - 1.9 * dt;
        p.vy = p.vy * (1 - 1.3 * dt) + 540 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.spin += p.spinSpeed * dt;
        const t = p.age / p.life;
        const fade = t < 0.65 ? 1 : 1 - (t - 0.65) / 0.35;
        const flip = Math.cos(p.spin); // a sequin turning in the light
        const facing = Math.abs(flip);
        context.save();
        context.translate(p.x, p.y);
        context.rotate(p.tilt);
        context.globalAlpha = fade * (0.5 + 0.5 * facing);
        context.fillStyle = p.color;
        if (p.star) {
          star(p.size * (0.55 + 0.55 * facing));
        } else {
          context.scale(flip || 0.01, 1);
          context.beginPath();
          context.arc(0, 0, p.size * 0.5, 0, Math.PI * 2);
          context.fill();
          if (facing > 0.9) { // the flash when it faces you
            context.globalAlpha = fade;
            context.fillStyle = '#ffffff';
            context.beginPath();
            context.arc(-p.size * 0.12, -p.size * 0.12, p.size * 0.2, 0, Math.PI * 2);
            context.fill();
          }
        }
        context.restore();
      }
      pieces.length = kept;
    }

    function tick(now) {
      step(Math.min((now - last) / 1000, 0.05));
      last = now;
      frame = pieces.length ? requestAnimationFrame(tick) : 0;
    }

    function start() {
      if (!frame && pieces.length) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    }

    // A handful thrown outwards from one point.
    function burst(x, y, amount = 28, power = 1) {
      if (!context || reducedMotion.matches) return;
      for (let i = 0; i < amount; i += 1) {
        const angle = Math.random() * Math.PI * 2;
        const speed = (80 + Math.random() * 280) * power;
        throwOne(x, y, Math.cos(angle) * speed, Math.sin(angle) * speed - 110 * power,
          3.5 + Math.random() * 5.5 * power, 0.9 + Math.random() * 1.1);
      }
      start();
    }

    // The same, from the middle of an element (kept inside the screen).
    function from(element, amount, power) {
      if (!element || !element.isConnected) return;
      const box = element.getBoundingClientRect();
      burst(
        Math.min(width - 8, Math.max(8, box.left + box.width / 2)),
        Math.min(height - 8, Math.max(8, box.top + box.height / 2)),
        amount, power);
    }

    // A shower over the whole screen.
    function rain(amount = 170) {
      if (!context || reducedMotion.matches) return;
      for (let i = 0; i < amount; i += 1) {
        throwOne(Math.random() * width, -20 - Math.random() * height * 0.45,
          (Math.random() - 0.5) * 120, 60 + Math.random() * 240,
          4 + Math.random() * 7, 1.7 + Math.random() * 1.3);
      }
      start();
    }

    let resizeTimer = 0;
    window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(resize, 150); });
    resize();

    // Every click or tap, wherever it lands. A click made from the keyboard
    // has no position: it sparkles from the control itself.
    document.addEventListener('click', (event) => {
      if (event.detail === 0 || (event.clientX === 0 && event.clientY === 0)) {
        if (event.target instanceof Element) from(event.target, 28);
      } else {
        burst(event.clientX, event.clientY, 28);
      }
    }, true);

    return { burst, from, rain };
  })();

  /* ── Who am I on this device ────────────────────────────────────────── */

  // Rights live on the server: creating a table sets a cookie, and /api/state
  // answers with the ids of the tables this browser created ("owned").
  // What is kept here is only a convenience: the seats taken from this device
  // (to highlight them) and the first name typed last time.
  let owned = new Set();
  const savedSeats = store.read('pn.seats', []);
  const mine = new Set(Array.isArray(savedSeats) ? savedSeats : []);
  const saveMine = () => store.write('pn.seats', [...mine]);
  let myName = store.read('pn.name', '');
  let adminKey = store.read('pn.admin', '');
  let adminOk = false;

  const ownsTable = (id) => owned.has(id);
  const canManage = (id) => adminOk || ownsTable(id);

  /* ── API ────────────────────────────────────────────────────────────── */

  class ApiError extends Error {
    constructor(message, status) { super(message); this.status = status; }
  }

  async function api(method, path, { body, admin = adminOk ? adminKey : '' } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (admin) headers['X-Admin-Key'] = admin;
    let response;
    try {
      response = await fetch(path, {
        method, headers, cache: 'no-store',
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new ApiError('Connexion impossible. Vérifiez votre réseau, puis réessayez.', 0);
    }
    if (response.status === 204) return null;
    let data = null;
    try { data = await response.json(); } catch { /* not JSON */ }
    if (!response.ok) {
      throw new ApiError((data && data.error) || 'Une erreur est survenue. Réessayez.', response.status);
    }
    return data;
  }

  /* ── Toasts ─────────────────────────────────────────────────────────── */

  const toasts = $('#toasts');
  function toast(message, kind = 'info') {
    const node = el('div', { class: `toast${kind === 'error' ? ' toast-error' : ''}`, text: message });
    toasts.append(node);
    while (toasts.children.length > 3) toasts.firstElementChild.remove();
    setTimeout(() => {
      node.classList.add('leaving');
      setTimeout(() => node.remove(), 320);
    }, kind === 'error' ? 6500 : 4200);
  }

  /* ── Stepper (− value +) ────────────────────────────────────────────── */

  function stepper({ min, max, value, labelledby, onchange }) {
    let lo = min, hi = max, current = value;
    const input = el('input', {
      class: 'stepper-value', type: 'number', inputmode: 'numeric',
      min, max, value, 'aria-labelledby': labelledby,
    });
    const minus = el('button', { class: 'stepper-btn', type: 'button', 'aria-label': 'Une de moins' }, icon('minus'));
    const plus = el('button', { class: 'stepper-btn', type: 'button', 'aria-label': 'Une de plus' }, icon('plus'));
    const root = el('div', { class: 'stepper' }, minus, input, plus);

    const clamp = (n) => Math.min(hi, Math.max(lo, Number.isFinite(n) ? Math.round(n) : lo));
    function sync(writeInput) {
      if (writeInput) input.value = current;
      minus.disabled = current <= lo;
      plus.disabled = current >= hi;
    }
    function set(next, { silent = false, writeInput = true } = {}) {
      const before = current;
      current = clamp(next);
      sync(writeInput);
      if (!silent && current !== before && onchange) onchange(current);
    }
    minus.addEventListener('click', () => set(current - 1));
    plus.addEventListener('click', () => set(current + 1));
    // While typing, follow the value without rewriting the field ("1" → "12").
    input.addEventListener('input', () => {
      if (input.value !== '') set(Number(input.value), { writeInput: false });
    });
    input.addEventListener('change', () => set(Number(input.value)));
    sync(true);

    return {
      root,
      get value() { return current; },
      set(next) { set(next, { silent: true }); },
      setRange(newMin, newMax) {
        lo = newMin; hi = newMax;
        input.min = lo; input.max = hi;
        set(current, { silent: true });
      },
    };
  }

  function fieldError(input, box, message) {
    box.textContent = message || '';
    box.hidden = !message;
    if (message) {
      input.setAttribute('aria-invalid', 'true');
      input.focus();
    } else {
      input.removeAttribute('aria-invalid');
    }
  }

  /* ── The table seen from above ──────────────────────────────────────── */

  function plan(table) {
    const total = table.capacity;
    const free = total - table.seats.length;
    const radius = Math.max(2.5, Math.min(5, (Math.PI * 25 / total) * 0.6));
    const drawing = svg('svg', { class: 'plan', viewBox: '0 0 64 64', 'aria-hidden': 'true' });
    for (let i = 0; i < total; i += 1) {
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / total;
      const seat = table.seats[i];
      const state = !seat ? 'free' : mine.has(seat.id) ? 'me' : 'taken';
      drawing.append(svg('circle', {
        class: `seat seat-${state}`,
        cx: (32 + 25 * Math.cos(angle)).toFixed(2),
        cy: (32 + 25 * Math.sin(angle)).toFixed(2),
        r: radius.toFixed(2),
      }));
    }
    drawing.append(svg('circle', { class: 'plan-top', cx: 32, cy: 32, r: 15.5 }));
    const number = svg('text', { class: 'plan-count', x: 32, y: 32.5, 'text-anchor': 'middle', 'dominant-baseline': 'central' });
    number.textContent = free;
    drawing.append(number);
    return drawing;
  }

  /* ── One table card ─────────────────────────────────────────────────── */

  const knownSeats = new Set(); // seats already shown once: only new ones animate in
  let firstPaintDone = false;

  function createCard(tableId) {
    let table = null;
    let signature = '';
    let mode = 'idle'; // idle | seat | edit
    let armedSeat = null;
    let armedTimer = 0;
    let deleteArmed = false;
    let deleteTimer = 0;
    let busy = false;

    const planBox = el('div', { class: 'plan-box' });
    const name = el('h2', { class: 'table-name' });
    const meta = el('p', { class: 'table-meta' });
    const guests = el('ul', { class: 'guests', 'aria-label': 'Convives' });

    const takeButton = el('button', { class: 'btn btn-ink', type: 'button', onclick: () => setMode('seat') });
    const editButton = el('button', {
      class: 'btn btn-quiet btn-icon btn-edit', type: 'button', 'aria-label': 'Modifier la table',
      onclick: () => setMode('edit'),
    }, icon('pencil'));
    const actions = el('div', { class: 'table-actions' }, takeButton, editButton);

    // Take a seat / add a guest
    const seatId = `seat-name-${tableId}`;
    const seatLabel = el('label', { for: seatId });
    const seatInput = el('input', {
      class: 'field', id: seatId, type: 'text', maxlength: NAME_MAX,
      autocomplete: 'given-name', autocapitalize: 'words', enterkeyhint: 'done',
      'aria-describedby': `${seatId}-error`,
    });
    const seatSubmit = el('button', { class: 'btn btn-ink', type: 'submit', text: 'Valider' });
    const seatError = el('p', { class: 'error', id: `${seatId}-error`, hidden: true });
    const seatHint = el('p', { class: 'hint', text: 'Sans prénom, la place s’affiche « Place réservée ».' });
    const seatForm = el('form', { class: 'inline-form', novalidate: true, hidden: true, onsubmit: submitSeat },
      seatLabel,
      el('div', { class: 'inline-row' }, seatInput, seatSubmit),
      seatError, seatHint,
      el('div', { class: 'form-actions' },
        el('button', { class: 'btn btn-quiet', type: 'button', text: 'Fermer', onclick: () => setMode('idle') })));

    // Edit the table (owner or organiser)
    const editId = `edit-name-${tableId}`;
    const editInput = el('input', {
      class: 'field', id: editId, type: 'text', maxlength: NAME_MAX, autocomplete: 'off',
      autocapitalize: 'words', 'aria-describedby': `${editId}-error`,
    });
    const editError = el('p', { class: 'error', id: `${editId}-error`, hidden: true });
    const capacityLabelId = `edit-capacity-${tableId}`;
    const capacity = stepper({ min: MIN_SEATS, max: MAX_SEATS, value: MIN_SEATS, labelledby: capacityLabelId });
    const deleteButton = el('button', { class: 'btn btn-quiet btn-danger', type: 'button', text: 'Supprimer la table', onclick: removeTable });
    const editForm = el('form', { class: 'inline-form', novalidate: true, hidden: true, onsubmit: submitEdit },
      el('div', { class: 'field-group' }, el('label', { for: editId, text: 'Nom de la réservation' }), editInput, editError),
      el('div', { class: 'field-group' }, el('span', { class: 'label', id: capacityLabelId, text: 'Places à table' }), capacity.root),
      el('div', { class: 'form-actions' },
        el('button', { class: 'btn btn-ink', type: 'submit', text: 'Enregistrer' }),
        el('button', { class: 'btn btn-quiet', type: 'button', text: 'Annuler', onclick: () => setMode('idle') }),
        deleteButton));

    const root = el('article', { class: 'glass table', id: `table-${tableId}` },
      el('header', { class: 'table-head' }, planBox, el('div', { class: 'table-title' }, name, meta)),
      guests, actions, seatForm, editForm);

    function setMode(next) {
      mode = next;
      deleteArmed = false;
      fieldError(seatInput, seatError, '');
      fieldError(editInput, editError, '');
      if (mode === 'seat') {
        seatInput.value = canManage(tableId) ? '' : myName;
      }
      if (mode === 'edit') {
        editInput.value = table.name;
        capacity.setRange(Math.max(MIN_SEATS, table.seats.length), MAX_SEATS);
        capacity.set(table.capacity);
      }
      paint(table, true);
      if (mode === 'seat') seatInput.focus();
      if (mode === 'edit') editInput.focus();
      if (mode === 'idle' && root.contains(document.activeElement) === false) {
        (takeButton.hidden ? editButton : takeButton).focus({ preventScroll: true });
      }
    }

    function chip(seat) {
      const isMine = mine.has(seat.id);
      const label = seat.name || 'Place réservée';
      const classes = ['guest'];
      if (!seat.name) classes.push('guest-anon');
      if (isMine) classes.push('guest-me');
      if (firstPaintDone && !knownSeats.has(seat.id)) classes.push('guest-new');
      knownSeats.add(seat.id);
      const item = el('li', { class: classes.join(' ') }, el('span', { class: 'guest-name', text: label }));
      if (canManage(tableId)) {
        const armed = armedSeat === seat.id;
        item.append(el('button', {
          class: `guest-x${armed ? ' armed' : ''}`, type: 'button',
          'aria-label': `${armed ? 'Confirmer : libérer' : 'Libérer'} ${seat.name ? `la place de ${seat.name}` : 'cette place réservée'}`,
          onclick: () => freeSeat(seat),
        }, armed ? 'Libérer ?' : icon('x')));
      }
      return item;
    }

    function paint(next, force = false) {
      table = next;
      const manager = canManage(tableId);
      const free = table.capacity - table.seats.length;
      const nextSignature = JSON.stringify([table, manager, mode, armedSeat, deleteArmed, busy,
        table.seats.map((seat) => mine.has(seat.id))]);
      if (!force && nextSignature === signature) return;
      signature = nextSignature;

      if (mode === 'seat' && free === 0) mode = 'idle';
      if (mode === 'edit' && !manager) mode = 'idle';

      const hadFocus = guests.contains(document.activeElement);
      root.classList.toggle('is-full', free === 0);
      planBox.replaceChildren(plan(table));
      name.textContent = table.name;
      meta.replaceChildren(`Table de ${table.capacity} · `,
        el('strong', { text: free === 0 ? 'complète' : count(free, 'place libre', 'places libres') }));
      guests.replaceChildren(...table.seats.map(chip));
      guests.hidden = table.seats.length === 0;
      if (hadFocus) (guests.querySelector('.armed') || guests.querySelector('.guest-x') || takeButton).focus({ preventScroll: true });

      takeButton.replaceChildren(icon('plus'), manager ? 'Ajouter un convive' : 'Prendre une place');
      takeButton.hidden = free === 0 || mode !== 'idle';
      editButton.hidden = !manager || mode !== 'idle';
      actions.hidden = takeButton.hidden && editButton.hidden;

      seatForm.hidden = mode !== 'seat';
      seatLabel.textContent = manager ? 'Prénom du convive' : 'Votre prénom';
      seatHint.hidden = !manager;
      seatSubmit.disabled = busy;
      editForm.hidden = mode !== 'edit';
      deleteButton.textContent = deleteArmed ? 'Confirmer la suppression' : 'Supprimer la table';
      deleteButton.classList.toggle('armed', deleteArmed);
    }

    // Runs one action on this table; resolves to true when it succeeded.
    async function run(task) {
      if (busy) return false;
      busy = true;
      paint(table, true);
      let done = false;
      try {
        await task();
        done = true;
      } catch (error) {
        toast(error.message, 'error');
      } finally {
        busy = false;
        await refresh();
        if (cards.has(tableId)) paint(table, true);
      }
      return done;
    }

    function submitSeat(event) {
      event.preventDefault();
      const manager = canManage(tableId);
      const guest = seatInput.value.trim().replace(/\s+/g, ' ');
      if (!guest && !manager) {
        fieldError(seatInput, seatError, 'Indiquez votre prénom pour prendre la place.');
        return;
      }
      fieldError(seatInput, seatError, '');
      run(async () => {
        const seat = await api('POST', `/api/tables/${tableId}/seats`, { body: { name: guest } });
        if (manager) {
          seatInput.value = '';
        } else {
          mine.add(seat.id);
          saveMine();
          myName = guest;
          store.write('pn.name', myName);
          mode = 'idle';
          toast(`C’est noté, ${guest} : votre place est réservée.`);
        }
      }).then((done) => {
        if (done) sparkle.from(guests.lastElementChild || root, 46, 1.5);
        if (mode === 'seat') seatInput.focus();
      });
    }

    function freeSeat(seat) {
      if (armedSeat !== seat.id) {
        armedSeat = seat.id;
        clearTimeout(armedTimer);
        armedTimer = setTimeout(() => { armedSeat = null; paint(table, true); }, 4000);
        paint(table, true);
        const armedButton = guests.querySelector('.armed');
        if (armedButton) armedButton.focus({ preventScroll: true });
        return;
      }
      clearTimeout(armedTimer);
      armedSeat = null;
      run(async () => {
        await api('DELETE', `/api/seats/${seat.id}`);
        if (mine.delete(seat.id)) saveMine();
        toast('La place est de nouveau libre.');
      }).then((done) => { if (done) sparkle.from(planBox, 24); });
    }

    function submitEdit(event) {
      event.preventDefault();
      const nextName = editInput.value.trim().replace(/\s+/g, ' ');
      if (!nextName) {
        fieldError(editInput, editError, 'Indiquez un nom de réservation.');
        return;
      }
      fieldError(editInput, editError, '');
      run(async () => {
        await api('PATCH', `/api/tables/${tableId}`, { body: { name: nextName, capacity: capacity.value } });
        mode = 'idle';
        toast('Table mise à jour.');
      }).then((done) => { if (done) sparkle.from(planBox, 36, 1.3); });
    }

    function removeTable() {
      if (!deleteArmed) {
        deleteArmed = true;
        clearTimeout(deleteTimer);
        deleteTimer = setTimeout(() => { deleteArmed = false; paint(table, true); }, 4000);
        paint(table, true);
        return;
      }
      clearTimeout(deleteTimer);
      const box = root.getBoundingClientRect();
      run(async () => {
        await api('DELETE', `/api/tables/${tableId}`);
        toast('Table supprimée.');
      }).then((done) => {
        if (done) sparkle.burst(box.left + box.width / 2, Math.max(40, box.top + Math.min(box.height, 240) / 2), 44, 1.4);
      });
    }

    return {
      root,
      paint,
      flash() {
        root.classList.remove('is-flash');
        void root.offsetWidth;
        root.classList.add('is-flash');
      },
    };
  }

  /* ── Page state ─────────────────────────────────────────────────────── */

  const tablesBox = $('#tables');
  const tally = $('#tally');
  const yours = $('#yours');
  const emptyBox = $('#empty');
  const errorBox = $('#load-error');
  const closing = $('#closing');

  const cards = new Map(); // table id → card
  let order = [];          // table ids in display order (stable while you browse)
  let state = null;
  let etag = '';
  let requestNumber = 0;
  let offline = false;

  function goToTable(id) {
    const card = cards.get(id);
    if (!card) return;
    card.root.scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth', block: 'center' });
    card.flash();
  }

  function render() {
    const tables = state.tables;
    const byId = new Map(tables.map((table) => [table.id, table]));

    if (!firstPaintDone) {
      // First visit: your tables first, then tables with room, then full ones.
      const rank = (table) => {
        if (ownsTable(table.id) || table.seats.some((seat) => mine.has(seat.id))) return 0;
        return table.seats.length < table.capacity ? 1 : 2;
      };
      order = tables.slice().sort((a, b) => rank(a) - rank(b)).map((table) => table.id);
      tablesBox.replaceChildren();
      tablesBox.removeAttribute('aria-busy');
    } else {
      order = order.filter((id) => byId.has(id));
      for (const table of tables) if (!order.includes(table.id)) order.push(table.id);
    }

    for (const [id, card] of cards) {
      if (!byId.has(id)) { card.root.remove(); cards.delete(id); }
    }
    order.forEach((id, index) => {
      let card = cards.get(id);
      if (!card) { card = createCard(id); cards.set(id, card); }
      card.paint(byId.get(id));
      if (tablesBox.children[index] !== card.root) tablesBox.insertBefore(card.root, tablesBox.children[index] || null);
    });

    const guests = tables.reduce((sum, table) => sum + table.seats.length, 0);
    const free = tables.reduce((sum, table) => sum + table.capacity - table.seats.length, 0);
    tally.textContent = tables.length === 0
      ? 'Aucune table pour l’instant'
      : `${count(tables.length, 'table', 'tables')} · ${count(guests, 'convive', 'convives')} · ${count(free, 'place libre', 'places libres')}`;

    const myTables = tables.filter((table) => ownsTable(table.id) || table.seats.some((seat) => mine.has(seat.id)));
    yours.replaceChildren(...myTables.map((table) =>
      el('button', { class: 'chip-link', type: 'button', onclick: () => goToTable(table.id), 'aria-label': `Voir votre table : ${table.name}` },
        icon('pin'), table.name)));
    yours.hidden = myTables.length === 0;

    emptyBox.hidden = tables.length !== 0;
    closing.hidden = tables.length === 0;
    errorBox.hidden = true;
    firstPaintDone = true;
  }

  function repaintAll() {
    if (state) {
      for (const table of state.tables) {
        const card = cards.get(table.id);
        if (card) card.paint(table, true);
      }
      render();
    }
  }

  function forgetFreedSeats() {
    const seatIds = new Set(state.tables.flatMap((table) => table.seats.map((seat) => seat.id)));
    let changed = false;
    for (const id of mine) if (!seatIds.has(id)) { mine.delete(id); changed = true; }
    if (changed) saveMine();
  }

  async function refresh() {
    const number = ++requestNumber;
    try {
      const response = await fetch('/api/state', {
        cache: 'no-store', headers: etag ? { 'If-None-Match': etag } : {},
      });
      if (number !== requestNumber) return;
      if (response.status !== 304) {
        if (!response.ok) throw new Error(String(response.status));
        const next = await response.json();
        if (number !== requestNumber) return;
        etag = response.headers.get('ETag') || '';
        const first = state === null;
        state = next;
        owned = new Set(next.owned);
        if (first) forgetFreedSeats();
        render();
      }
      if (offline) { offline = false; toast('Connexion rétablie.'); }
    } catch {
      if (number !== requestNumber) return;
      if (state === null) {
        tablesBox.replaceChildren();
        tablesBox.removeAttribute('aria-busy');
        errorBox.hidden = false;
        tally.textContent = 'Tables indisponibles';
      } else if (!offline) {
        offline = true;
        toast('Connexion perdue : les places affichées ne sont peut-être plus à jour.', 'error');
      }
    }
  }

  let pollTimer = 0;
  function poll() {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(async () => {
      if (!document.hidden) await refresh();
      poll();
    }, POLL_MS);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  $('#retry').addEventListener('click', () => { errorBox.hidden = true; tally.textContent = 'Chargement des tables…'; refresh(); });

  /* ── Create a table ─────────────────────────────────────────────────── */

  const createPanel = $('#create-panel');
  const createForm = $('#create-form');
  const openCreate = $('#open-create');
  const nameInput = $('#c-name');
  const nameError = $('#c-name-error');
  const guestsBox = $('#c-guests-box');
  const guestInputs = $('#c-guests');
  const summary = $('#c-summary');
  const createSubmit = $('#c-submit');
  let guestNames = [];

  const takenStepper = stepper({
    min: 0, max: 6, value: 1, labelledby: 'c-taken-label', onchange: syncCreateForm,
  });
  const capacityStepper = stepper({
    min: MIN_SEATS, max: MAX_SEATS, value: 6, labelledby: 'c-capacity-label',
    onchange: (value) => { takenStepper.setRange(0, value); syncCreateForm(); },
  });
  $('#c-capacity').append(capacityStepper.root);
  $('#c-taken').append(takenStepper.root);

  function syncCreateForm() {
    const taken = takenStepper.value;
    const free = capacityStepper.value - taken;
    // Keep what was typed; add or remove fields at the end.
    guestNames = Array.from(guestInputs.querySelectorAll('input'), (input) => input.value).concat(guestNames.slice(guestInputs.children.length));
    while (guestInputs.children.length > taken) guestInputs.lastElementChild.remove();
    while (guestInputs.children.length < taken) {
      const index = guestInputs.children.length;
      guestInputs.append(el('input', {
        class: 'field', type: 'text', maxlength: NAME_MAX, autocomplete: 'off', autocapitalize: 'words',
        placeholder: `Convive ${index + 1}`, 'aria-label': `Prénom du convive ${index + 1}`,
        value: guestNames[index] || '',
      }));
    }
    guestsBox.hidden = taken === 0;
    summary.textContent = free === 0
      ? 'La table sera complète : personne d’autre ne pourra s’y installer.'
      : `Il restera ${count(free, 'place libre', 'places libres')} pour les autres.`;
  }

  function toggleCreate(open) {
    createPanel.hidden = !open;
    openCreate.setAttribute('aria-expanded', String(open));
    if (open) {
      syncCreateForm();
      createPanel.scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth', block: 'nearest' });
      nameInput.focus({ preventScroll: true });
    }
  }

  openCreate.addEventListener('click', () => toggleCreate(createPanel.hidden));
  $('#c-cancel').addEventListener('click', () => { toggleCreate(false); openCreate.focus(); });
  document.addEventListener('click', (event) => {
    if (event.target.closest('[data-open-create]')) {
      toggleCreate(true);
      createPanel.scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth', block: 'center' });
    }
  });

  createForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = nameInput.value.trim().replace(/\s+/g, ' ');
    if (!name) {
      fieldError(nameInput, nameError, 'Indiquez le nom de la réservation.');
      return;
    }
    fieldError(nameInput, nameError, '');
    createSubmit.disabled = true;
    try {
      const guests = Array.from(guestInputs.querySelectorAll('input'), (input) => input.value.trim());
      const created = await api('POST', '/api/tables', {
        body: { name, capacity: capacityStepper.value, guests },
      });
      order.unshift(created.id);
      createForm.reset();
      guestNames = [];
      guestInputs.replaceChildren();
      capacityStepper.set(6);
      takenStepper.setRange(0, 6);
      takenStepper.set(1);
      toggleCreate(false);
      await refresh();
      goToTable(created.id);
      sparkle.rain();
      toast('Table créée. Partagez la page pour que les autres s’y installent.');
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      createSubmit.disabled = false;
    }
  });

  /* ── Share ──────────────────────────────────────────────────────────── */

  $('#share').addEventListener('click', async () => {
    const url = location.origin + location.pathname;
    try {
      if (navigator.share) {
        await navigator.share({ title: document.title, url });
      } else {
        await navigator.clipboard.writeText(url);
        toast('Lien copié : collez-le dans votre message.');
      }
    } catch (error) {
      if (error && error.name !== 'AbortError') toast(`Copiez ce lien : ${url}`);
    }
  });

  /* ── Organiser link: /#admin=<clé> ──────────────────────────────────── */

  const adminBar = $('#admin-bar');
  function setAdmin(ok) {
    adminOk = ok;
    adminBar.hidden = !ok;
    repaintAll();
  }
  $('#admin-quit').addEventListener('click', () => {
    adminKey = '';
    store.write('pn.admin', '');
    setAdmin(false);
  });
  function readAdminLink() {
    const hash = new URLSearchParams(location.hash.slice(1));
    if (!hash.has('admin')) return false;
    adminKey = hash.get('admin') || '';
    store.write('pn.admin', adminKey);
    history.replaceState(null, '', location.pathname + location.search);
    return true;
  }
  function verifyAdmin() {
    if (!adminKey) return;
    api('GET', '/api/admin', { admin: adminKey })
      .then(() => setAdmin(true))
      .catch((error) => {
        if (error.status === 403) {
          adminKey = '';
          store.write('pn.admin', '');
          setAdmin(false);
          toast('Ce lien d’organisation n’est pas valide.', 'error');
        }
      });
  }
  readAdminLink();
  verifyAdmin();
  window.addEventListener('hashchange', () => { if (readAdminLink()) verifyAdmin(); });

  /* ── Snowfall ───────────────────────────────────────────────────────── */

  function snowfall(canvas) {
    const context = canvas.getContext('2d');
    if (!context) return;
    const sprite = document.createElement('canvas');
    sprite.width = sprite.height = 32;
    const spriteContext = sprite.getContext('2d');
    const glow = spriteContext.createRadialGradient(16, 16, 0, 16, 16, 16);
    glow.addColorStop(0, 'rgba(255,255,255,1)');
    glow.addColorStop(0.45, 'rgba(255,255,255,.75)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    spriteContext.fillStyle = glow;
    spriteContext.fillRect(0, 0, 32, 32);

    let width = 0, height = 0, flakes = [], frame = 0, last = 0;

    function flake(anywhere) {
      const depth = Math.random(); // 0 far … 1 near
      return {
        x: Math.random() * width,
        y: anywhere ? Math.random() * height : -12,
        size: 2.5 + depth * depth * 9,
        speed: 14 + depth * 46,
        sway: 6 + Math.random() * 16,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.45 + depth * 0.5,
      };
    }

    function resize() {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      const wanted = Math.round(Math.min(120, (width * height) / 7000));
      flakes = Array.from({ length: wanted }, () => flake(true));
      draw();
    }

    function draw() {
      context.clearRect(0, 0, width, height);
      for (const f of flakes) {
        context.globalAlpha = f.alpha;
        context.drawImage(sprite, f.x + Math.sin(f.phase) * f.sway, f.y, f.size, f.size);
      }
    }

    function tick(now) {
      frame = requestAnimationFrame(tick);
      const elapsed = now - last;
      if (elapsed < 30) return; // ~30 fps is plenty for drifting snow
      last = now;
      const dt = Math.min(elapsed, 80) / 1000;
      for (let i = 0; i < flakes.length; i += 1) {
        const f = flakes[i];
        f.y += f.speed * dt;
        f.phase += dt * (0.4 + f.speed / 90);
        if (f.y > height + 12) flakes[i] = flake(false);
      }
      draw();
    }

    function sync() {
      cancelAnimationFrame(frame);
      if (!reducedMotion.matches && !document.hidden) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    }

    let resizeTimer = 0;
    window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(resize, 150); });
    document.addEventListener('visibilitychange', sync);
    reducedMotion.addEventListener('change', sync);
    resize();
    sync();
  }

  /* ── Go ─────────────────────────────────────────────────────────────── */

  snowfall($('#snow'));
  refresh().then(poll);
})();
