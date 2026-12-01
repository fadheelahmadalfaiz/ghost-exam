// ==UserScript==
// @name         SISKU Exam Ghost (anti-keluar-layar)
// @namespace    sisku.exam.ghost
// @version      1.1
// @description  Menahan status "keluar layar" saat ujian SISKU: spoof visibility/focus, blok listener, paksa heartbeat 'here'.
// @match        https://sisku.up.railway.app/*
// @run-at       document-start
// @grant        none
// @updateURL    https://github.com/fadheelahmadalfaiz/ghost-exam/releases/latest/download/sisku-exam-ghost.user.js
// @downloadURL  https://github.com/fadheelahmadalfaiz/ghost-exam/releases/latest/download/sisku-exam-ghost.user.js
// @supportURL   https://github.com/fadheelahmadalfaiz/ghost-exam/issues
// ==/UserScript==

/*  Cara pakai
    1. Pasang Violentmonkey / Tampermonkey, tambah file ini sebagai script baru.
    2. Buka SISKU, login, masuk ujian seperti biasa (Mulai ujian seperti normal).
    3. Indikator "GHOST ON" muncul kiri bawah = aktif. Klik untuk pause/resume.
    Syarat agar brute script ini jalan:
    - Halaman ujian yang sama (sesi) harus sudah di-start dengan cara normal, supaya
      sessionId & endpoint presence-nya sudah terekam dulu.
*/

(function () {
  'use strict';

  if (window.__siskuGhost) return;

  const HEARTBEAT_MS = 20_000;
  const BLOCKED_EVENTS = ['visibilitychange', 'blur', 'pagehide', 'focusout'];

  const state = {
    enabled: true,
    realHidden: false,
    sessionId: '',
    lastBody: { state: 'here', leaveCount: 0, answered: 0 },
    timer: null,
    worker: null,
    hits: 0,
    recentGet: new Map()
  };
  window.__siskuGhost = state;

  // ---------- 1. Spoof properti document ----------
  const spoof = (proto, prop, value) => {
    try {
      Object.defineProperty(proto, prop, {
        configurable: true,
        get() { return typeof value === 'function' ? value() : value; }
      });
    } catch (_) {}
  };

  spoof(Document.prototype, 'hidden', false);
  spoof(Document.prototype, 'visibilityState', 'visible');
  spoof(Document.prototype, 'webkitVisibilityState', 'visible');
  spoof(Document.prototype, 'webkitHidden', false);
  spoof(Document.prototype, 'hasFocus', () => true);
  spoof(window, 'onblur', null);
  spoof(window, 'onfocus', null);

  // ---------- 2. Blok listener app untuk event pemicu ----------
  const isBlocked = (type) => state.enabled && BLOCKED_EVENTS.includes(String(type));

  const origAddDoc = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, listener, options) {
    if (isBlocked(type)) {
      const wrapped = function (event) {
        state.hits++;
        paint();
        return listener.call(this, event);
      };
      // app tetap mendaftar, tapi event-nya dimatikan di capture fase oleh gerbang di bawah
      return origAddDoc.call(this, type, wrapped, options);
    }
    return origAddDoc.call(this, type, listener, options);
  };

  // Gerbang capture paling awal: matikan propagasi event pemicu
  // (capture di window & document sebelum listener app mana pun)
  const gate = (event) => {
    if (event.type === 'visibilitychange') {
      state.realHidden = !!(document.visibilityState === 'hidden');
      if (!state.realHidden && state.enabled) setTimeout(beat, 300);
    }
    if (!isBlocked(event.type)) return;
    if (event.type === 'visibilitychange' && !state.enabled) return;
    event.stopImmediatePropagation();
    event.stopPropagation();
    state.hits++;
    paint();
  };
  origAddDoc.call(window, 'blur', gate, true);
  origAddDoc.call(window, 'pagehide', gate, true);
  origAddDoc.call(document, 'visibilitychange', gate, true);
  origAddDoc.call(document, 'focusout', gate, true);

  // ---------- 3. Rewrite fetch presence -> selalu 'here', leaveCount 0 ----------
  const origFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    const isPresence = /\/api\/v1\/exams\/[^/]+\/presence/.test(url);
    if (isPresence && init && init.method === 'POST' && state.enabled) {
      const m = url.match(/\/api\/v1\/exams\/([^/]+)\/presence/);
      if (m) state.sessionId = decodeURIComponent(m[1]);
      let body = {};
      try { body = JSON.parse(init.body || '{}'); } catch (_) { body = {}; }
      const patched = Object.assign({}, body, { state: 'here', leaveCount: 0 });
      delete patched.awayMs;
      state.lastBody = patched;
      init = Object.assign({}, init, { body: JSON.stringify(patched) });
    }
    const method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();
    // Saat tab benar-benar tersembunyi, document.hidden sudah di-spoof jadi false,
    // jadi polling app tidak lagi berhenti sendiri. Rem GET berulang supaya limit 40/15 mnt tidak jebol.
    if (state.enabled && state.realHidden && method === 'GET' && url.startsWith('/api/v1/')) {
      const hit = state.recentGet.get(url);
      if (hit && Date.now() - hit.t < 12_000) {
        return Promise.resolve(new Response(hit.text, { status: hit.status, headers: hit.headers }));
      }
      return origFetch(input, init).then(async (res) => {
        const copy = res.clone();
        try {
          const text = await copy.text();
          state.recentGet.set(url, { t: Date.now(), text, status: res.status, headers: res.headers });
          if (state.recentGet.size > 120) state.recentGet.delete(state.recentGet.keys().next().value);
        } catch (_) {}
        return res;
      });
    }
    return origFetch(input, init);
  };

  // ---------- 4. Heartbeat sendiri (worker, tahan throttling) ----------
  function beat() {
    if (!state.enabled || !state.sessionId) return;
    origFetch('/api/v1/exams/' + encodeURIComponent(state.sessionId) + '/presence', {
      method: 'POST',
      credentials: 'same-origin',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({}, state.lastBody, { state: 'here', leaveCount: 0 }))
    }).catch(() => {});
  }

  function startTimer() {
    stopTimer();
    const src = 'let t=null;onmessage=e=>{if(e.data==="start"){clearInterval(t);t=setInterval(()=>postMessage(1),' + HEARTBEAT_MS + ');}if(e.data==="stop"){clearInterval(t);t=null;}};';
    try {
      state.worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      state.worker.onmessage = beat;
      state.worker.postMessage('start');
    } catch (_) {
      state.timer = setInterval(beat, HEARTBEAT_MS);
    }
  }

  function stopTimer() {
    if (state.worker) { try { state.worker.postMessage('stop'); state.worker.terminate(); } catch (_) {} state.worker = null; }
    if (state.timer) { clearInterval(state.timer); state.timer = null; }
  }

  // ---------- 5. Indikator ----------
  let badge;
  function paint() {
    if (!badge) return;
    badge.textContent = state.enabled ? 'GHOST ON' : 'GHOST OFF';
    badge.style.background = state.enabled ? '#065f46' : '#b91c1c';
    badge.title = 'Anti keluar layar: ' + (state.enabled ? 'AKTIF' : 'NONAKTIF') + ' · event dicegat: ' + state.hits;
  }

  function mount() {
    badge = document.createElement('button');
    badge.type = 'button';
    badge.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:2147483647;padding:6px 9px;border:0;border-radius:8px;' +
      'font:600 11px/1.2 system-ui,sans-serif;color:#fff;background:#065f46;opacity:.85;cursor:pointer;letter-spacing:.4px';
    badge.addEventListener('click', () => {
      state.enabled = !state.enabled;
      if (state.enabled) { startTimer(); beat(); } else { stopTimer(); }
      paint();
    });
    document.body.append(badge);
    paint();
  }

  const boot = () => {
    if (!document.body) return setTimeout(boot, 50);
    mount();
    startTimer();
    beat();
    // jaga-jaga kalau app mengganti document.body / SPA re-render
    setInterval(() => { if (!document.body.contains(badge)) mount(); }, 3000);
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  // ---------- 6. Kalau benar-benar terlihat balik, kirim 'here' segera ----------
  origAddDoc.call(document, 'visibilitychange', () => { if (state.enabled) setTimeout(beat, 300); }, true);
})();
