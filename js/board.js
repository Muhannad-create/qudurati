// لوحة الشطرنج: Chessground + ألوان اللوحة + أيقونات تصنيف النقلات + شريط التقييم
import { Chessground } from '../vendor/chessground.js';
import { Chess } from '../vendor/chess.js';
import { CLASSES, winPct, evalText } from './review.js';
import { moveSound, play } from './sound.js';

export const THEMES = {
  green:  { ar: 'أخضر',   light: '#eeeed2', dark: '#769656' },
  brown:  { ar: 'خشبي',   light: '#f0d9b5', dark: '#b58863' },
  blue:   { ar: 'أزرق',   light: '#dee3e6', dark: '#8ca2ad' },
  ice:    { ar: 'جليدي',  light: '#e8eef2', dark: '#7d9db4' },
  purple: { ar: 'بنفسجي', light: '#efeaf4', dark: '#8877b7' },
  sand:   { ar: 'رملي',   light: '#f3e7cf', dark: '#c29d6b' },
  night:  { ar: 'ليلي',   light: '#9aa6b1', dark: '#4d5b67' },
  coral:  { ar: 'مرجاني', light: '#f2e2d4', dark: '#d08467' },
};

export function applyTheme(name) {
  const t = THEMES[name] || THEMES.green;
  const sq = [];
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) if ((r + f) % 2) sq.push(`<rect x="${f}" y="${r}" width="1" height="1"/>`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" shape-rendering="crispEdges"><rect width="8" height="8" fill="${t.light}"/><g fill="${t.dark}">${sq.join('')}</g></svg>`;
  const s = document.documentElement.style;
  s.setProperty('--board-img', `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`);
  s.setProperty('--sq-light', t.light);
  s.setProperty('--sq-dark', t.dark);
}

const iconSvg = cls => {
  const c = CLASSES[cls]; if (!c) return '';
  return `<span class="cls-ico" style="--c:${c.color}" title="${c.ar}">${c.sym}</span>`;
};
export const classIcon = iconSvg;

// promotion: نختار الوزير تلقائياً إلا إذا المستخدم يبي غيره
function dests(chess) {
  const d = new Map();
  for (const m of chess.moves({ verbose: true })) {
    if (!d.has(m.from)) d.set(m.from, []);
    d.get(m.from).push(m.to);
  }
  return d;
}

export class Board {
  constructor(wrap, prefs, { onUserMove } = {}) {
    this.prefs = prefs;
    wrap.innerHTML = `<div class="evalbar" hidden><div class="evalfill"></div><span class="evaltxt"></span></div><div class="boardbox"><div class="cgw"></div><div class="icons"></div><div class="promo" hidden></div></div>`;
    this.wrap = wrap;
    this.el = wrap.querySelector('.cgw');
    this.iconsEl = wrap.querySelector('.icons');
    this.barEl = wrap.querySelector('.evalbar');
    this.promoEl = wrap.querySelector('.promo');
    this.orientation = 'white';
    this.onUserMove = onUserMove;
    this.chess = new Chess();
    this.cg = Chessground(this.el, {
      fen: this.chess.fen(),
      coordinates: prefs.coords !== false,
      animation: { enabled: prefs.anim > 0, duration: prefs.anim ?? 200 },
      highlight: { lastMove: true, check: true },
      movable: { free: false, color: 'both', showDests: prefs.legal !== false, dests: dests(this.chess), events: { after: (o, d) => this._after(o, d) } },
      premovable: { enabled: false, events: { set: () => play('premove') } },
      draggable: { showGhost: true },
      drawable: { enabled: true, visible: true },
    });
    this.setEvalBar(null);
    // لما يتغير حجم اللوحة لازم نعيد رسم القطع في أماكنها
    let lastW = 0;
    this.ro = new ResizeObserver(() => { const w = this.el.clientWidth; if (w && w !== lastW) { lastW = w; this.cg.redrawAll(); } });
    this.ro.observe(this.el);
  }
  updatePrefs(p) {
    this.prefs = p;
    this.cg.set({ coordinates: p.coords !== false, animation: { enabled: p.anim > 0, duration: p.anim }, movable: { showDests: p.legal !== false } });
    this.cg.redrawAll();
    this.barEl.hidden = p.evalbar === false || this._noBar;
  }
  // عرض موقف. opts: {lastMove:[from,to], interactive, icon:{sq, cls}, arrows:[{orig,dest,brush}]}
  show(fen, opts = {}) {
    this._opts = { ...opts, instant: true };
    this.chess = new Chess(fen);
    const turn = this.chess.turn() === 'w' ? 'white' : 'black';
    const instant = opts.instant || !this._shown; this._shown = true;
    if (instant) this.cg.set({ animation: { enabled: false } });
    this.cg.set({
      fen, turnColor: turn, lastMove: opts.lastMove, check: this.chess.inCheck() ? turn : false,
      movable: { color: opts.interactive === false ? undefined : (opts.onlyColor || turn), dests: opts.interactive === false ? new Map() : dests(this.chess) },
      // بري موف: تحرك وأنت تنتظر دور الخصم، وتنلعب على طول بعد نقلته
      premovable: { enabled: !!opts.premove && opts.interactive !== false },
    });
    if (opts.interactive === false || !opts.premove) this.cg.cancelPremove();
    if (instant) this.cg.set({ animation: { enabled: this.prefs.anim > 0, duration: this.prefs.anim } });
    this.setIcon(opts.icon);
    this.cg.setAutoShapes(opts.arrows || []);
  }
  setIcon(icon) {
    this.iconsEl.innerHTML = '';
    if (!icon || this.prefs.icons === false || !CLASSES[icon.cls]) return;
    const f = icon.sq.charCodeAt(0) - 97, r = +icon.sq[1] - 1;
    const x = this.orientation === 'white' ? f : 7 - f, y = this.orientation === 'white' ? 7 - r : r;
    this.iconsEl.innerHTML = `<div class="sq-ico" style="left:${(x + 1) * 12.5}%;top:${y * 12.5}%">${iconSvg(icon.cls)}</div>`;
  }
  flip(o) {
    this.orientation = o || (this.orientation === 'white' ? 'black' : 'white');
    this.cg.set({ orientation: this.orientation });
    this.wrap.classList.toggle('flipped', this.orientation === 'black');
  }
  // يلعب البري موف إذا في واحد محفوظ (بعد نقلة الخصم)
  playPremove() { return this.cg.playPremove(); }
  setEvalBar(ev, hide) {
    this._noBar = !!hide;
    this.barEl.hidden = hide || this.prefs.evalbar === false;
    const w = ev ? winPct(ev) : 50;
    this.barEl.style.setProperty('--w', w + '%');
    const t = this.barEl.querySelector('.evaltxt');
    t.textContent = ev ? evalText(ev).replace('+', '') : '';
    t.className = 'evaltxt ' + (w >= 50 ? 'low' : 'high');
  }
  async _after(orig, dest) {
    const piece = this.chess.get(orig);
    let promotion;
    if (piece?.type === 'p' && (dest[1] === '8' || dest[1] === '1')) {
      promotion = await this._askPromo(piece.color, dest);
      if (!promotion) { this.show(this.chess.fen(), this._opts); return; } // ألغى الترقية
    }
    let m = null;
    try { m = this.chess.move({ from: orig, to: dest, promotion }); } catch {}
    if (!m) { play('illegal'); this.show(this.chess.fen()); return; }
    moveSound(m, this.chess);
    this.onUserMove?.(m, this.chess);
  }
  // اختيار الترقية مثل lichess: عمود فوق مربع الترقية، الوزير أول. الضغط برا يلغي
  _askPromo(color, dest) {
    return new Promise(res => {
      const el = this.promoEl;
      const f = dest.charCodeAt(0) - 97, x = this.orientation === 'white' ? f : 7 - f;
      const atTop = (this.orientation === 'white') === (color === 'w');
      const NAME = { q: 'queen', n: 'knight', r: 'rook', b: 'bishop' }, AR = { q: 'وزير', n: 'حصان', r: 'قلعة', b: 'فيل' };
      el.innerHTML = `<div class="cg-wrap promo-col" style="left:${x * 12.5}%;${atTop ? 'top:0' : 'bottom:0'};flex-direction:${atTop ? 'column' : 'column-reverse'}">${['q', 'n', 'r', 'b'].map(p => `<button type="button" data-p="${p}" aria-label="${AR[p]}" title="${AR[p]}"><piece class="${color === 'w' ? 'white' : 'black'} ${NAME[p]}"></piece></button>`).join('')}</div>`;
      el.hidden = false;
      const done = p => { el.hidden = true; removeEventListener('keydown', key); res(p); };
      const key = e => { if (e.key === 'Escape') done(null); };
      addEventListener('keydown', key);
      el.onclick = e => { const b = e.target.closest('button[data-p]'); done(b ? b.dataset.p : null); };
    });
  }
}
