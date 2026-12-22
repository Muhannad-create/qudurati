// أدوات عامة: عناصر الصفحة، التخزين، التنسيق
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
export const fmt = n => (n == null || Number.isNaN(n) ? '—' : Math.round(n).toLocaleString('en'));
export const fmt1 = n => (n == null || Number.isNaN(n) ? '—' : (Math.round(n * 10) / 10).toLocaleString('en'));

export function fmtDate(ms) {
  if (!ms) return '—';
  const d = new Date(ms);
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
}

export function fmtClock(s) {
  if (s == null) return '';
  s = Math.max(0, s);
  const m = Math.floor(s / 60), r = s - m * 60;
  if (m >= 60) return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(Math.floor(r)).padStart(2, '0')}`;
  return s < 20 ? `${m}:${r.toFixed(1).padStart(4, '0')}` : `${m}:${String(Math.floor(r)).padStart(2, '0')}`;
}

// localStorage آمن
export const ls = {
  get(k, d) { try { const v = localStorage.getItem('q.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('q.' + k, JSON.stringify(v)); } catch {} },
};

// IndexedDB بسيط: مخزن واحد key/value
let dbp;
function db() {
  if (!dbp) dbp = new Promise((res) => {
    try {
      const r = indexedDB.open('qudurati', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    } catch { res(null); }
  });
  return dbp;
}
const mem = new Map(); // بديل إذا IndexedDB غير متاح
export const idb = {
  async get(k) {
    const d = await db(); if (!d) return mem.get(k);
    return new Promise(r => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => r(q.result); q.onerror = () => r(undefined); });
  },
  async set(k, v) {
    const d = await db(); if (!d) { mem.set(k, v); return; }
    return new Promise(r => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => r(); t.onerror = () => r(); });
  },
  async del(k) {
    const d = await db(); if (!d) { mem.delete(k); return; }
    return new Promise(r => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').delete(k); t.oncomplete = () => r(); t.onerror = () => r(); });
  },
  async prefix(p) { // كل القيم اللي مفتاحها يبدأ بـ p
    const d = await db();
    if (!d) return [...mem].filter(([k]) => k.startsWith(p)).map(([, v]) => v);
    return new Promise(r => {
      const q = d.transaction('kv').objectStore('kv').getAll(IDBKeyRange.bound(p, p + '\uffff'));
      q.onsuccess = () => r(q.result || []); q.onerror = () => r([]);
    });
  },
  async clear() {
    const d = await db(); mem.clear(); if (!d) return;
    return new Promise(r => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').clear(); t.oncomplete = () => r(); t.onerror = () => r(); });
  },
};

export function toast(msg, ms = 2600) {
  let t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), ms);
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));

// سجل النشاط اليومي (للخطة الأسبوعية): logAct('puz') ...
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function logAct(kind, n = 1) {
  const A = ls.get('act', {}), k = dayKey();
  (A[k] ||= {})[kind] = (A[k][kind] || 0) + n;
  const keys = Object.keys(A).sort(); while (keys.length > 70) delete A[keys.shift()];
  ls.set('act', A);
}
