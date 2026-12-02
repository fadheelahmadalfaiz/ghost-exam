// ==UserScript==
// @name         SISKU Exam Ghost (anti-keluar-layar)
// @namespace    sisku.exam.ghost
// @version      1.5
// @description  Menahan status "keluar layar" saat ujian SISKU: spoof visibility/focus, blok listener, paksa heartbeat 'here' dengan backoff rate limit. Indikator tersembunyi.
// @match        https://sisku.up.railway.app/*
// @updateURL    https://github.com/fadheelahmadalfaiz/ghost-exam/releases/latest/download/sisku-exam-ghost.user.js
// @downloadURL  https://github.com/fadheelahmadalfaiz/ghost-exam/releases/latest/download/sisku-exam-ghost.user.js
// @supportURL   https://github.com/fadheelahmadalfaiz/ghost-exam/issues
// @run-at       document-start
// @grant        none
// ==/UserScript==

/*  Cara pakai
    1. Pasang Violentmonkey / Tampermonkey, tambah file ini sebagai script baru.
    2. Buka SISKU, login, masuk ujian seperti normal.
    3. Tidak ada badge di layar. Kendali:
       Ctrl+Shift+G = aktif/nonaktif (ada toast singkat)
       Ctrl+Shift+H = tampilkan status sebentar
       Ctrl+Shift+B = tampilkan/sembunyikan badge kecil
       HP: tekan lama sudut kiri-bawah 0,7 dtk = ON/OFF; ketuk 3x = status
       URL: #ghost=off / #ghost=on / #ghost=status
       Console: __siskuGhost.setEnabled(false) / __siskuGhost.status()
    Syarat: sesi ujian harus sudah di-start normal lebih dulu agar sessionId terekam.
*/

(function () {
  'use strict';

  if (window.__siskuGhost) return;

  const HEARTBEAT_MS = 20_000;
  const HEARTBEAT_SLOW_MS = 35_000;
  const BACKOFF_MS = 30_000;
  const CACHE_TTL = 8_000;
  const RL_LOW_FOR = 180_000;
  const BLOCKED_EVENTS = ['visibilitychange', 'blur', 'pagehide', 'focusout'];
  const EXAM_ONLY_EVENTS = ['blur', 'focusout'];

  // nilai asli diambil sebelum spoof supaya bisa dipulihkan dan dipakai sebagai fallback
  const originalHasFocus = Document.prototype.hasFocus;
  const originalDescriptors = [
    [Document.prototype, 'hidden'],
    [Document.prototype, 'visibilityState'],
    [Document.prototype, 'webkitVisibilityState'],
    [Document.prototype, 'webkitHidden'],
    [Document.prototype, 'hasFocus'],
    [window, 'onblur'],
    [window, 'onfocus']
  ].map(([target, prop]) => [target, prop, Object.getOwnPropertyDescriptor(target, prop)]);

  const state = {
    enabled: true,
    realHidden: document.visibilityState === 'hidden',
    spoofed: false,
    sessionId: '',
    lastAnswered: 0,
    timer: null,
    hits: 0,
    rlLowUntil: 0,
    backoffUntil: 0,
    recentGet: new Map(),
    audio: null,
    lastBeatAt: 0
  };
  window.__siskuGhost = state;

  const examActive = () => {
    const runner = document.querySelector('#exam-runner');
    return Boolean(runner && !runner.hidden);
  };

  // ---------- 1. Spoof properti document ----------
  const applySpoof = () => {
    if (state.spoofed) return;
    state.spoofed = true;
    const define = (target, prop, desc) => {
      try { Object.defineProperty(target, prop, desc); } catch (_) {}
    };
    define(Document.prototype, 'hidden', { configurable: true, get: () => false });
    define(Document.prototype, 'visibilityState', { configurable: true, get: () => 'visible' });
    define(Document.prototype, 'webkitVisibilityState', { configurable: true, get: () => 'visible' });
    define(Document.prototype, 'webkitHidden', { configurable: true, get: () => false });
    // hanya memaksa true di dalam ujian; di luar ujian ikut nilai asli
    define(Document.prototype, 'hasFocus', {
      configurable: true,
      writable: true,
      value() { return state.enabled && examActive() ? true : originalHasFocus.call(document); }
    });
    // accessor ber-setter supaya assignment `window.onblur = fn` tetap berfungsi
    ['onblur', 'onfocus'].forEach((prop) => {
      let stored = null;
      define(window, prop, {
        configurable: true,
        get: () => stored,
        set: (fn) => { stored = fn; }
      });
    });
  };

  const revertSpoof = () => {
    if (!state.spoofed) return;
    state.spoofed = false;
    originalDescriptors.forEach(([target, prop, desc]) => {
      try {
        if (desc) Object.defineProperty(target, prop, desc);
        else delete target[prop];
      } catch (_) {}
    });
  };

  applySpoof();

  // ---------- 2. Blok listener: berbasis fase, tidak bergantung urutan ----------
  const isBlocked = (type) => {
    const name = String(type);
    if (!state.enabled || !BLOCKED_EVENTS.includes(name)) return false;
    if (EXAM_ONLY_EVENTS.includes(name)) return examActive();
    return true;
  };

  const origAddDoc = EventTarget.prototype.addEventListener;
  const origRemoveDoc = EventTarget.prototype.removeEventListener;

  let listenerSeq = 0;
  const listenerIds = new WeakMap();
  const idOf = (fn) => {
    if (typeof fn !== 'function' && !(fn && typeof fn.handleEvent === 'function')) return 'nonfn';
    let id = listenerIds.get(fn);
    if (!id) { id = ++listenerSeq; listenerIds.set(fn, id); }
    return id;
  };
  // target -> Map(key -> wrapper) agar removeEventListener tetap bekerja
  const wrappers = new WeakMap();

  const captureFlag = (options) => (typeof options === 'boolean' ? options : Boolean(options && options.capture));

  EventTarget.prototype.addEventListener = function (type, listener, options) {
    if (!listener || !BLOCKED_EVENTS.includes(String(type))) return origAddDoc.call(this, type, listener, options);
    const key = `${type}|${captureFlag(options)}|${idOf(listener)}`;
    let perTarget = wrappers.get(this);
    if (!perTarget) { perTarget = new Map(); wrappers.set(this, perTarget); }

    const wrapped = function (event) {
      if (isBlocked(event.type)) { state.hits++; paint(); return undefined; }
      return listener.call(this, event);
    };
    perTarget.set(key, wrapped);
    return origAddDoc.call(this, type, wrapped, options);
  };

  EventTarget.prototype.removeEventListener = function (type, listener, options) {
    const perTarget = wrappers.get(this);
    const key = `${type}|${captureFlag(options)}|${idOf(listener)}`;
    const wrapped = perTarget && perTarget.get(key);
    if (wrapped) { perTarget.delete(key); return origRemoveDoc.call(this, type, wrapped, options); }
    return origRemoveDoc.call(this, type, listener, options);
  };

  // Gerbang di window fase capture = simpul pertama rantai propagasi, jadi tetap jalan
  // walau listener aplikasi sudah terdaftar lebih dulu di document.
  const gate = (event) => {
    if (event.type === 'visibilitychange') {
      state.realHidden = !!(document.visibilityState === 'hidden');
      if (!state.realHidden && state.enabled) setTimeout(beat, 300);
    }
    if (!isBlocked(event.type)) return;
    event.stopImmediatePropagation();
    event.stopPropagation();
    state.hits++;
    paint();
  };
  origAddDoc.call(window, 'visibilitychange', gate, true);
  origAddDoc.call(window, 'pagehide', gate, true);
  origAddDoc.call(window, 'blur', gate, true);
  origAddDoc.call(window, 'focusout', gate, true);
  origAddDoc.call(document, 'visibilitychange', gate, true);
  origAddDoc.call(document, 'pagehide', gate, true);
  origAddDoc.call(document, 'blur', gate, true);
  origAddDoc.call(document, 'focusout', gate, true);

  // ---------- 3. Hook fetch: rewrite presence + rem GET + backoff ----------
  const origFetch = window.fetch.bind(window);

  const countAnswered = () => {
    const cards = document.querySelectorAll('#exam-question-list .exam-question');
    let total = 0;
    cards.forEach((card) => {
      const controls = card.querySelectorAll('input, textarea');
      for (const control of controls) {
        if (control.type === 'radio' || control.type === 'checkbox') { if (control.checked) { total++; break; } }
        else if (String(control.value || '').trim()) { total++; break; }
      }
    });
    return total;
  };

  const readPresenceBody = (payload) => {
    try {
      const body = JSON.parse(payload || '{}');
      body.state = 'here';
      body.leaveCount = 0;
      body.answered = Math.max(countAnswered(), Number(body.answered) || 0);
      delete body.awayMs;
      return JSON.stringify(body);
    } catch (_) {
      return JSON.stringify({ state: 'here', leaveCount: 0, answered: countAnswered() });
    }
  };

  const noteRateLimit = (headers) => {
    const raw = headers && headers.get && headers.get('ratelimit');
    if (!raw) return;
    const match = raw.match(/r=(\d+)/);
    if (!match) return;
    if (Number(match[1]) <= 8) state.rlLowUntil = Date.now() + RL_LOW_FOR;
  };

  window.fetch = function (input, init) {
    const isRequest = typeof Request !== 'undefined' && input instanceof Request;
    const url = isRequest ? input.url : (typeof input === 'string' ? input : (input && input.url) || '');
    const method = ((init && init.method) || (isRequest && input.method) || 'GET').toUpperCase();

    const sessionMatch = url.match(/\/api\/v1\/exams\/([^/]+)\/(?:presence|start|submit)/);
    if (sessionMatch) state.sessionId = decodeURIComponent(sessionMatch[1]);

    if (state.enabled && method === 'POST' && /\/presence$/.test(url)) {
      if (isRequest) {
        const clone = input.clone();
        return clone.text().then((text) => origFetch(new Request(clone, {
          method: 'POST',
          body: readPresenceBody(text)
        })));
      }
      init = Object.assign({}, init, { body: readPresenceBody(init && init.body) });
    }

    const cacheableGet = state.enabled && state.realHidden && method === 'GET' && url.startsWith('/api/v1/');
    if (!cacheableGet) return origFetch(input, init);

    const key = method + ' ' + url;
    const hit = state.recentGet.get(key);
    if (hit && Date.now() - hit.t < CACHE_TTL) {
      return Promise.resolve(new Response(hit.text, { status: hit.status, headers: hit.headers }));
    }
    return origFetch(input, init).then(async (res) => {
      noteRateLimit(res.headers);
      if (res.status >= 400) return res;
      const type = res.headers.get('content-type') || '';
      if (!/json|text/.test(type)) return res;
      if (res.headers.get('cache-control') === 'no-store') return res;
      const copy = res.clone();
      try {
        const text = await copy.text();
        state.recentGet.set(key, { t: Date.now(), text, status: res.status, headers: res.headers });
        if (state.recentGet.size > 120) state.recentGet.delete(state.recentGet.keys().next().value);
      } catch (_) {}
      return res;
    });
  };

  // ---------- 4. Heartbeat: jadwal adaptif + penjaga throttle audio ----------
  const keepAliveAudio = () => {
    if (state.audio) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0.0001;
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      state.audio = { ctx, osc };
      resumeAudio();
    } catch (_) {}
  };

  const resumeAudio = () => {
    if (state.audio && state.audio.ctx.state === 'suspended') state.audio.ctx.resume().catch(() => {});
  };

  const dropAudio = () => {
    if (!state.audio) return;
    try { state.audio.osc.stop(); state.audio.ctx.close(); } catch (_) {}
    state.audio = null;
  };

  const nextDelay = () => {
    const now = Date.now();
    if (state.backoffUntil > now) return Math.max(4000, state.backoffUntil - now);
    return state.rlLowUntil > now ? HEARTBEAT_SLOW_MS : HEARTBEAT_MS;
  };

  function beat() {
    if (!state.enabled || !state.sessionId) return;
    state.lastBeatAt = Date.now();
    state.lastAnswered = countAnswered();
    origFetch('/api/v1/exams/' + encodeURIComponent(state.sessionId) + '/presence', {
      method: 'POST',
      credentials: 'same-origin',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: 'here', leaveCount: 0, answered: state.lastAnswered })
    }).then((res) => {
      noteRateLimit(res.headers);
      if (res.status === 429) state.backoffUntil = Date.now() + BACKOFF_MS;
    }).catch(() => {});
  }

  function schedule() {
    clearTimeout(state.timer);
    if (!state.enabled) return;
    state.timer = setTimeout(() => { beat(); schedule(); }, nextDelay());
  }

  function startTimer() {
    keepAliveAudio();
    schedule();
  }

  function stopTimer() {
    clearTimeout(state.timer);
    state.timer = null;
    dropAudio();
  }

  // ---------- 5. Indikator (tersembunyi; kendali lewat pintasan) ----------
  let badge;
  let toastEl;

  const statusText = () => (state.enabled ? 'AKTIF' : 'NONAKTIF') +
    ' · event dicegat: ' + state.hits +
    ' · jeda: ' + Math.round(nextDelay() / 1000) + 's' +
    (state.sessionId ? '' : ' · sesi belum terekam');

  function paint() {
    if (!badge) return;
    badge.textContent = state.enabled ? 'GHOST ON' : 'GHOST OFF';
    badge.style.background = state.enabled ? '#065f46' : '#b91c1c';
    badge.title = 'Anti keluar layar: ' + statusText();
  }

  function toast(message, ms = 1600) {
    if (!document.body) return;
    if (!toastEl || !document.body.contains(toastEl)) {
      toastEl = document.createElement('div');
      toastEl.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:2147483647;' +
        'padding:7px 12px;border-radius:999px;background:rgba(15,23,42,.9);color:#f8fafc;' +
        'font:600 11px/1.3 system-ui,sans-serif;letter-spacing:.3px;pointer-events:none;opacity:0;' +
        'transition:opacity .18s ease';
      document.body.append(toastEl);
    }
    toastEl.textContent = message;
    toastEl.style.opacity = '1';
    clearTimeout(toastEl.hideTimer);
    toastEl.hideTimer = setTimeout(() => { toastEl.style.opacity = '0'; }, ms);
  }

  function setEnabled(next) {
    state.enabled = next;
    if (state.enabled) { applySpoof(); startTimer(); beat(); }
    else { stopTimer(); revertSpoof(); }
    paint();
  }

  function toggleEnabled() {
    setEnabled(!state.enabled);
    toast('Ghost ' + (state.enabled ? 'AKTIF' : 'NONAKTIF') + ' · ' + statusText());
  }

  function mount() {
    badge = document.createElement('button');
    badge.type = 'button';
    badge.hidden = true;
    badge.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:2147483647;padding:6px 9px;border:0;border-radius:8px;' +
      'font:600 11px/1.2 system-ui,sans-serif;color:#fff;background:#065f46;opacity:.85;cursor:pointer;letter-spacing:.4px';
    badge.addEventListener('click', toggleEnabled);
    document.body.append(badge);
    paint();
  }

  const boot = () => {
    if (!document.body) return setTimeout(boot, 50);
    mount();
    mountHotspot();
    applyHashCommand();
    startTimer();
    beat();
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  // Pintasan: Ctrl+Shift+G = ON/OFF, Ctrl+Shift+H = status, Ctrl+Shift+B = tampilkan badge
  document.addEventListener('keydown', (event) => {
    if (!event.ctrlKey || !event.shiftKey || event.altKey) return;
    const key = String(event.key || '').toLowerCase();
    if (key === 'g') { event.preventDefault(); toggleEnabled(); }
    else if (key === 'h') { event.preventDefault(); toast('Ghost ' + statusText(), 2400); }
    else if (key === 'b') {
      event.preventDefault();
      badge.hidden = !badge.hidden;
      toast('Badge ' + (badge.hidden ? 'disembunyikan' : 'ditampilkan'));
    }
  }, true);

  // Kendali darurat dari console: __siskuGhost.setEnabled(false) / .status()
  state.setEnabled = setEnabled;
  state.status = () => ({ enabled: state.enabled, sessionId: state.sessionId, hits: state.hits, nextDelay: nextDelay() });

  // ---------- 5b. Kendali sentuh (HP tanpa keyboard) ----------
  // Zona 30x30 px di sudut kiri-bawah, transparan:
  //   tekan lama 0,7 dtk  -> aktif/nonaktif
  //   ketuk 3x cepat      -> tampilkan status
  function mountHotspot() {
    const spot = document.createElement('div');
    spot.setAttribute('aria-hidden', 'true');
    spot.style.cssText = 'position:fixed;left:0;bottom:0;width:30px;height:30px;z-index:2147483646;' +
      'background:transparent;touch-action:manipulation;-webkit-tap-highlight-color:transparent';
    let pressTimer = null;
    let moved = false;
    let taps = 0;
    let tapTimer = null;

    const cancelPress = () => { if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; } };

    spot.addEventListener('touchstart', () => {
      moved = false;
      cancelPress();
      pressTimer = setTimeout(() => {
        pressTimer = null;
        if (moved) return;
        toggleEnabled();
        if (navigator.vibrate) { try { navigator.vibrate(18); } catch (_) {} }
      }, 700);
    }, { passive: true });

    spot.addEventListener('touchmove', () => { moved = true; cancelPress(); }, { passive: true });
    spot.addEventListener('touchcancel', () => { moved = true; cancelPress(); }, { passive: true });

    spot.addEventListener('touchend', () => {
      if (!pressTimer) return;
      cancelPress();
      taps += 1;
      clearTimeout(tapTimer);
      tapTimer = setTimeout(() => { taps = 0; }, 900);
      if (taps >= 3) {
        taps = 0;
        toast('Ghost ' + statusText(), 2400);
      }
    }, { passive: true });

    spot.addEventListener('contextmenu', (event) => event.preventDefault());
    document.body.append(spot);
  }

  // Cadangan lewat URL (tanpa reload): tambahkan #ghost=off / #ghost=on / #ghost=status
  function applyHashCommand() {
    const raw = String(location.hash || '').replace(/^#/, '');
    if (!raw.toLowerCase().startsWith('ghost')) return;
    const value = (raw.split(/[=:]/)[1] || '').toLowerCase();
    if (value === 'off') setEnabled(false);
    else if (value === 'on') setEnabled(true);
    else toast('Ghost ' + statusText(), 2400);
    try { history.replaceState(null, '', location.pathname + location.search); } catch (_) {}
  }

  window.addEventListener('hashchange', applyHashCommand);

  // Interaksi pertama membangunkan AudioContext (Chromium menangguhkannya sebelum gesture)
  ['pointerdown', 'keydown', 'touchstart'].forEach((ev) => {
    document.addEventListener(ev, () => { if (state.enabled) { keepAliveAudio(); resumeAudio(); } }, { passive: true });
  });

  // ---------- 6. Sinyal pemulihan ----------
  origAddDoc.call(document, 'visibilitychange', () => { if (state.enabled) setTimeout(beat, 300); }, true);
  origAddDoc.call(window, 'pageshow', () => { if (state.enabled) setTimeout(beat, 500); }, true);
  window.addEventListener('online', () => { if (state.enabled) { state.backoffUntil = 0; beat(); } });
})();
