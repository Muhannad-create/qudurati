// التدريب: اللعب ضد البوت (من نقاط ضعفي) والتكتيك من مبارياتي
import { Chess } from '../vendor/chess.js';
import { $, $$, esc, ls, pct, toast, logAct } from './util.js';
import { Board, classIcon } from './board.js';
import { play, moveSound } from './sound.js';
import { CLASSES, moverPct, fenKey, pvToSan, evalText } from './review.js';
import { getBook } from './data.js';
import { openingLessons } from './openings.js';
import { detectThemes, puzzleRating, updateRating } from './tactics.js';
import { humanMove } from './repertoire.js';

let X = null; // السياق من app.js: { S, lite, getLive, go, openGame, cleanup, curTc, tcChips, bindTcChips }
export const initTrain = ctx => { X = ctx; };

const NOTA = /((?:\.{3})?[A-Za-z0-9][A-Za-z0-9.+#=\-'’]*(?:\s+(?:\.{3})?[A-Za-z0-9][A-Za-z0-9.+#=\-'’]*)*)/;
const nota = t => String(t ?? '').split(NOTA).map((x, i) => (i % 2 ? `<bdi dir="ltr">${esc(x)}</bdi>` : esc(x))).join('');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const uciOf = m => m.from + m.to + (m.promotion || '');
const sideAr = c => (c === 'w' ? 'الأبيض' : 'الأسود');
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const matFor = (c, color) => { let s = 0; for (const row of c.board()) for (const q of row) if (q) s += (q.color === color ? 1 : -1) * VAL[q.type]; return s; };

// أزرار التنقل بين النقلات (نفس ترتيب اللوحة: من اليسار لليمين)
const NAV_ICONS = {
  first: '<svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg>',
  prev: '<svg viewBox="0 0 24 24"><path d="M17 5v14L6 12z"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M7 5v14l11-7z"/></svg>',
  last: '<svg viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM4 5v14l11-7z"/></svg>',
  flip: '<svg viewBox="0 0 24 24"><path d="M7 3 3 7h3v10h2V7h3zm10 18 4-4h-3V7h-2v10h-3z"/></svg>',
};
const NAV_AR = { first: 'البداية', prev: 'النقلة السابقة', next: 'النقلة التالية', last: 'آخر نقلة', flip: 'اقلب اللوحة' };
export function navButtons(keys = ['first', 'prev', 'next', 'last', 'flip']) {
  return keys.map(k => `<button type="button" class="ghost" data-k="${k}" aria-label="${NAV_AR[k]}" title="${NAV_AR[k]}">${NAV_ICONS[k]}</button>`).join('');
}
// يربط الأسهم في الكيبورد: ← السابقة، → التالية، ↑ البداية، ↓ النهاية
export function bindNavKeys(fn) {
  const key = e => {
    if (e.target.closest('input,textarea,select') || e.altKey || e.ctrlKey || e.metaKey) return;
    const map = { ArrowRight: 'next', ArrowLeft: 'prev', ArrowUp: 'first', ArrowDown: 'last', Home: 'first', End: 'last', f: 'flip' };
    if (map[e.key]) { e.preventDefault(); fn(map[e.key]); }
  };
  addEventListener('keydown', key); X.cleanup(() => removeEventListener('keydown', key));
}
const movesHtml = (sans, cur, startPly = 0) => {
  let h = '';
  sans.forEach((s, i) => {
    const ply = startPly + i;
    if (ply % 2 === 0) h += `<span class="n">${ply / 2 + 1}.</span>`;
    else if (i === 0) h += `<span class="n">${(ply + 1) / 2}.</span><span class="dots">…</span>`;
    h += `<button type="button" data-i="${i + 1}" ${i + 1 === cur ? 'aria-current="true"' : ''}>${esc(s)}</button>`;
  });
  return h;
};
const scrollMoves = el => { const b = el.querySelector('[aria-current]'); if (b) el.scrollTop = b.offsetTop - el.clientHeight / 2; else el.scrollTop = el.scrollHeight; };

// تصنيف نقلة بسيط أثناء اللعب (نفس حدود المراجعة)
function quickClass(loss, isBest, inBook, missed) {
  if (inBook) return 'book';
  if (isBest || loss <= 0.5) return 'best';
  if (missed && loss > 10) return 'miss';
  return loss <= 2 ? 'excellent' : loss <= 5 ? 'good' : loss <= 10 ? 'inaccuracy' : loss <= 20 ? 'mistake' : 'blunder';
}

// ———————————————————— البوت ————————————————————
export const BOTS = [
  { id: 'b8', name: 'مبتدئ', elo: 800, depth: 5, temp: 14, blunder: 0.12 },
  { id: 'b10', name: 'متوسط', elo: 1000, depth: 7, temp: 8, blunder: 0.06 },
  { id: 'b11', name: 'قدّك', elo: 1100, depth: 8, temp: 5.5, blunder: 0.045 },
  { id: 'b13', name: 'أقوى منك شوي', elo: 1300, depth: 10, temp: 3.5, blunder: 0.025 },
  { id: 'b16', name: 'قوي', elo: 1600, depth: 12, temp: 1.5, blunder: 0.008 },
  { id: 'max', name: 'المحرك كامل', elo: 3000, depth: 16, temp: 0, blunder: 0 },
];
const botAvatar = b => `<span class="avatar" style="--h:${(b.elo / 12) % 360}">${b.elo >= 3000 ? 'SF' : b.elo}</span>`;

// خطوط من خطتك: المواقف اللي لازم تتدرب عليها (الأسود ضد 1.e4 بالذات)
const DRILLS = [
  { k: 'qh5', label: '1.e4 e5 2.Qh5 (Wayward Queen)', line: ['e4', 'e5', 'Qh5'], color: 'b', why: 'لعبت 2...Nf6 عشر مرات وهي تخسر بيدق. الصح 2...Nc6.' },
  { k: 'bishop', label: "1.e4 e5 2.Bc4 (Bishop's Opening)", line: ['e4', 'e5', 'Bc4'], color: 'b', why: 'نتيجتك فيها 38%. العب 2...Nf6.' },
  { k: 'italian', label: '1.e4 e5 2.Nf3 Nc6 3.Bc4 (Italian Game)', line: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'], color: 'b', why: 'نتيجتك 45%. خطة 3...Bc5 مع ...Nf6 و ...d6 و ...O-O.' },
  { k: 'fried', label: '3...Nf6 4.Ng5 (Fried Liver)', line: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5'], color: 'b', why: 'بعد 4...d5 5.exd5 العب 5...Na5، مو 5...Nxd5.' },
  { k: 'four', label: '1.e4 e5 2.Nf3 Nc6 3.Nc3 Nf6 4.Bc4 (Four Knights)', line: ['e4', 'e5', 'Nf3', 'Nc6', 'Nc3', 'Nf6', 'Bc4'], color: 'b', why: 'نتيجتك 42%. جرّب 4...Nxe4 (fork trick).' },
  { k: 'scotch', label: '1.e4 e5 2.Nf3 Nc6 3.d4 (Scotch Game)', line: ['e4', 'e5', 'Nf3', 'Nc6', 'd4'], color: 'b', why: 'خذ البيدق: 3...exd4.' },
  { k: 'center', label: '1.e4 e5 2.d4 (Center Game)', line: ['e4', 'e5', 'd4'], color: 'b', why: '2...exd4 3.Qxd4 Nc6 وتكسب وقت على الوزير.' },
  { k: 'qgd', label: '1.d4 d5 2.c4 (Queen\'s Gambit)', line: ['d4', 'd5', 'c4'], color: 'b', why: 'خطة وحدة: 2...e6 و Nf6 و Be7 و O-O.' },
  { k: 'scandi', label: '1.e4 d5 (Scandinavian Defense)', line: ['e4', 'd5'], color: 'w', why: '2.exd5 Qxd5 3.Nc3 وتكسب وقت على الوزير.' },
  { k: 'elephant', label: '1.e4 e5 2.Nf3 d5 (Elephant Gambit)', line: ['e4', 'e5', 'Nf3', 'd5'], color: 'w', why: 'خذ البيدق: 3.exd5.' },
];

const rapidGames = () => X.S.games.filter(g => g.tclass === 'rapid');
function lessonDrills() {
  const getAn = id => { const a = X.S.analyses[id]; if (!a) return null; if (!a.lite) X.lite(id); return a; };
  return openingLessons(rapidGames(), getAn).filter(l => l.top.n >= 2).slice(0, 8).map((l, i) => ({
    k: 'les' + i, label: l.lineText || 'Start', line: l.line, color: l.color,
    why: `وصلت هالموقف ${l.n} مرات ولعبت ${l.top.san}. الأفضل ${l.bestSan}.`,
  }));
}
// مواقف كنت فيها فايز وما فزت: تدرّب تحوّل الفوز
function convertSpots() {
  const out = [];
  for (const g of rapidGames()) {
    if (g.res === 'win' || !X.S.analyses[g.id]) continue;
    const L = X.S.analyses[g.id].lite || (X.lite(g.id) && X.S.analyses[g.id].lite); if (!L) continue;
    for (let i = g.color === 'w' ? 16 : 17; i < g.sans.length; i += 2) {
      if ((L.ep[i - 2] ?? 0) >= 85 && (L.eb[i] ?? 0) >= 85 && (L.ep[i - 1] != null)) { out.push({ k: 'cv' + g.id, label: `ضد ${g.opp} · النقلة ${Math.floor(i / 2) + 1}`, line: g.sans.slice(0, i), color: g.color, why: `كنت فايز بوضوح و${g.res === 'draw' ? 'تعادلت' : 'خسرت'}. حوّلها لفوز.`, gid: g.id }); break; }
    }
    if (out.length >= 30) break;
  }
  return out;
}

export function botView(v) {
  const S = X.S;
  const st = ls.get('botcfg', { bot: 'b11', mode: 'start', color: 'w', pick: null });
  const log = ls.get('botlog', {});
  let drills = null, spots = null;
  const list = () => st.mode === 'opening' ? (drills ||= [...DRILLS, ...lessonDrills()]) : st.mode === 'convert' ? (spots ||= convertSpots()) : [];
  v.innerHTML = `
  <div class="review play">
    <div class="boardcol">
      <div class="player" id="pTop"></div>
      <div class="boardwrap" id="bb"></div>
      <div class="player" id="pBot"></div>
    </div>
    <div class="side" id="bside"></div>
  </div>`;
  let showEval = ls.get('botEval', true);
  const board = new Board($('#bb'), { ...S.prefs, evalbar: true }, { onUserMove: userMove });
  board.setEvalBar(null, !showEval);
  let lastEv = null;
  const evBar = ev => { if (ev) lastEv = ev; board.setEvalBar(lastEv, !showEval); };
  let G = null; // اللعبة الحالية

  const bot = () => BOTS.find(b => b.id === st.bot) || BOTS[2];
  const startOf = () => {
    if (st.mode === 'start') return { line: [], color: st.color === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : st.color };
    const L = list(); return L.find(d => d.k === st.pick) || L[0] || { line: [], color: 'w' };
  };
  const players = (color, b) => {
    const me = S.user || 'أنت';
    $('#pTop').innerHTML = `<span class="pl">${botAvatar(b)}<b>${esc(b.name)}</b><span class="mute small">(${b.elo >= 3000 ? 'أقصى قوة' : b.elo})</span></span>`;
    $('#pBot').innerHTML = `<span class="pl"><span class="avatar me">${esc(me[0].toUpperCase())}</span><b>${esc(me)}</b><span class="mute small">${sideAr(color)}</span></span>`;
  };

  function setup() {
    G = null;
    const s = startOf(), b = bot();
    const c = new Chess(); for (const m of s.line) c.move(m);
    board._shown = false; board.flip(s.color === 'w' ? 'white' : 'black');
    const h = c.history({ verbose: true }).at(-1);
    board.show(c.fen(), { interactive: false, lastMove: h ? [h.from, h.to] : undefined });
    players(s.color, b);
    const rec = log[b.id] || { w: 0, d: 0, l: 0 };
    const L = list();
    $('#bside').innerHTML = `
      <div class="card">
        <h1 class="ptitle">العب ضد البوت</h1>
        <p class="mute small">تدرّب على نقاط ضعفك. المدرب يقيّم كل نقلة تلعبها، وتقدر ترجع النقلة وتطلب تلميح. البوت يلعب مثل البشر: في الافتتاح يلعب نفس النقلات اللي لعبوها خصومك الحقيقيين ضدك، ويرد الأكل بسرعة، ويفكر أطول لما الموقف صعب.</p>
        <h3>المستوى</h3>
        <div class="bots">${BOTS.map(x => `<button type="button" class="botpick" data-b="${x.id}" aria-pressed="${x.id === b.id}">${botAvatar(x)}<span><b>${esc(x.name)}</b><small>${x.elo >= 3000 ? 'Stockfish' : x.elo}</small></span></button>`).join('')}</div>
        <p class="small mute" style="margin-top:8px">سجلك ضد «${esc(b.name)}»: <b class="win">${rec.w} فوز</b> · ${rec.d} تعادل · <b class="loss">${rec.l} خسارة</b></p>
        <h3>تبدأ من</h3>
        <div class="filters" id="mode">${[['start', 'البداية'], ['opening', 'افتتاحيات تتعبني'], ['convert', 'حوّل الفوز']].map(([k, t]) => `<button type="button" class="chip" data-m="${k}" aria-pressed="${st.mode === k}">${t}</button>`).join('')}</div>
        ${st.mode === 'start' ? `<h3>تلعب بـ</h3><div class="filters" id="col">${[['w', 'الأبيض'], ['r', 'عشوائي'], ['b', 'الأسود']].map(([k, t]) => `<button type="button" class="chip" data-c="${k}" aria-pressed="${st.color === k}">${t}</button>`).join('')}</div>` : ''}
        ${st.mode !== 'start' ? (L.length ? `<div class="drills" id="drills">${L.map(d => `<button type="button" class="drill" data-k="${d.k}" aria-pressed="${d.k === s.k}"><bdi dir="ltr">${esc(d.label)}</bdi><small>${sideAr(d.color)} · ${nota(d.why)}</small></button>`).join('')}</div>` : '<p class="mute">ما في مواقف كافية للحين. حلّل مباريات رابيد أكثر.</p>') : ''}
        <button type="button" class="big-btn" id="go" ${st.mode !== 'start' && !L.length ? 'disabled' : ''}>العب</button>
      </div>`;
    $$('.botpick').forEach(x => (x.onclick = () => { st.bot = x.dataset.b; save(); setup(); }));
    $$('#mode .chip').forEach(x => (x.onclick = () => { st.mode = x.dataset.m; st.pick = null; save(); setup(); }));
    $$('#col .chip').forEach(x => (x.onclick = () => { st.color = x.dataset.c; save(); setup(); }));
    $$('#drills .drill').forEach(x => (x.onclick = () => { st.pick = x.dataset.k; save(); setup(); }));
    $('#go').onclick = () => start(s, b);
  }
  const save = () => ls.set('botcfg', st);

  function start(s, b) {
    const c = new Chess(); for (const m of s.line) c.move(m);
    G = { b, me: s.color, start: s, chess: c, sans: [...s.line], fromPly: s.line.length, cls: [], pre: null, over: false, botLoss: 0, view: null, hint: 0, takebacks: 0 };
    getEng().newGame();
    renderPlaying(); showCurrent(); play('start'); lastEv = null; evBar(null);
    if (c.turn() !== G.me) botTurn(); else preAnalyze();
  }
  const getEng = () => X.getLive();

  function renderPlaying() {
    $('#bside').innerHTML = `
      <div class="card coachcard"><div class="coach" id="coach"><div><b>${esc(G.b.name)}</b><span class="mute">${G.start.why ? nota(G.start.why) : 'بالتوفيق! العب نقلتك.'}</span></div></div></div>
      <div class="moves" id="mv"></div>
      <div class="nav" id="nav">${navButtons(['first', 'prev', 'next', 'last', 'flip'])}</div>
      <div class="row btnrow">
        <button type="button" class="ghost" id="hint">تلميح</button>
        <button type="button" class="ghost" id="undo">ارجع نقلة</button>
        <button type="button" class="ghost" id="resign">استسلم</button>
      </div>
      <div class="row btnrow">
        <button type="button" class="ghost sm" id="evTog" aria-pressed="${showEval}">${showEval ? 'خبّي شريط التقييم' : 'أظهر شريط التقييم'}</button>
        <button type="button" class="ghost sm" id="pmTog" aria-pressed="${S.prefs.premove !== false}">${S.prefs.premove !== false ? 'البري موف: شغّال' : 'البري موف: مطفي'}</button>
      </div>`;
    $('#evTog').onclick = () => { showEval = !showEval; ls.set('botEval', showEval); evBar(); $('#evTog').textContent = showEval ? 'خبّي شريط التقييم' : 'أظهر شريط التقييم'; };
    $('#pmTog').onclick = () => { const on = S.prefs.premove === false; X.setPref('premove', on); $('#pmTog').textContent = on ? 'البري موف: شغّال' : 'البري موف: مطفي'; showCurrent(); };
    $('#nav').onclick = e => { const k = e.target.closest('button')?.dataset.k; if (k) nav(k); };
    $('#mv').onclick = e => { const i = e.target.closest('button')?.dataset.i; if (i) viewAt(+i); };
    $('#hint').onclick = hint;
    $('#undo').onclick = takeback;
    $('#resign').onclick = () => { if (G.over) return setup(); if (confirm('أكيد تبي تستسلم؟')) finish('loss', 'استسلمت'); };
    drawMoves();
  }
  function drawMoves() {
    const el = $('#mv'); if (!el) return;
    el.innerHTML = movesHtml(G.sans, G.view ?? G.sans.length, 0) + '';
    // أيقونات التصنيف جنب نقلاتي
    G.cls.forEach((c, i) => { if (!c) return; const btn = el.querySelector(`[data-i="${i + 1}"]`); if (btn) btn.insertAdjacentHTML('afterbegin', classIcon(c)); });
    scrollMoves(el);
  }
  function showCurrent(opts = {}) {
    const c = G.chess, h = c.history({ verbose: true }).at(-1);
    const lm = h ? [h.from, h.to] : (() => { const t = new Chess(); G.sans.forEach(s => t.move(s)); const x = t.history({ verbose: true }).at(-1); return x ? [x.from, x.to] : undefined; })();
    const premove = S.prefs.premove !== false;
    board.show(c.fen(), { lastMove: lm, interactive: !G.over && (c.turn() === G.me || premove), premove, onlyColor: G.me === 'w' ? 'white' : 'black', ...opts });
  }
  function viewAt(n) {
    n = Math.max(0, Math.min(G.sans.length, n));
    if (n === G.sans.length) { G.view = null; showCurrent(); drawMoves(); return; }
    G.view = n;
    const t = new Chess(); G.sans.slice(0, n).forEach(s => t.move(s));
    const h = t.history({ verbose: true }).at(-1);
    board.show(t.fen(), { lastMove: h ? [h.from, h.to] : undefined, interactive: false, icon: h && G.cls[n - 1] ? { sq: h.to, cls: G.cls[n - 1] } : undefined });
    drawMoves();
  }
  function nav(k) {
    if (!G) return;
    if (k === 'flip') { board.flip(); return viewAt(G.view ?? G.sans.length); }
    const cur = G.view ?? G.sans.length;
    viewAt(k === 'first' ? 0 : k === 'prev' ? cur - 1 : k === 'next' ? cur + 1 : G.sans.length);
  }
  bindNavKeys(k => G && nav(k));

  function preAnalyze() {
    const fen = G.chess.fen();
    G.pre = { fen, p: getEng().analyze(fen, { depth: 12, multipv: 1, maxTime: 2500 }) };
    const g0 = G; G.pre.p.then(r => { if (g0 === G && G.chess.fen() === fen) evBar(r.lines[0]); });
  }

  async function userMove(m) {
    if (!G || G.over || G.view != null) { if (G) viewAt(G.sans.length); return; }
    const before = G.chess.fen();
    const mv = G.chess.move(m.san);
    G.sans.push(mv.san); G.view = null; G.hint = 0;
    const idx = G.sans.length - 1;
    G.cls[idx] = null; drawMoves();
    showCurrent(); // تقدر تحط بري موف وأنت تنتظر
    const gen = G;
    // تقييم النقلة
    const pre = G.pre && G.pre.fen === before ? await G.pre.p : await getEng().analyze(before, { depth: 12, maxTime: 2500 });
    if (gen !== G) return;
    const after = await getEng().analyze(G.chess.fen(), { depth: 12, maxTime: 2500 });
    if (gen !== G || G.sans.length - 1 !== idx) return;
    evBar(after.lines[0]);
    const bestUci = pre.lines[0]?.pv?.[0] || pre.best;
    const loss = Math.max(0, moverPct(pre.lines[0], G.me) - moverPct(after.lines[0], G.me));
    const inBook = idx < 30 && getBook()?.[fenKey(G.chess.fen())] !== undefined && loss < 5;
    const cls = quickClass(loss, uciOf(mv) === bestUci, inBook, G.botLoss >= 10);
    G.cls[idx] = cls;
    const bestSan = bestUci && bestUci !== uciOf(mv) && !['book', 'best', 'excellent'].includes(cls) ? pvToSan(before, [bestUci], 1)[0] : null;
    coach(cls, mv.san, bestSan, after.lines[0]);
    board.setIcon({ sq: mv.to, cls });
    drawMoves();
    if (checkEnd()) return;
    await sleep(250);
    if (gen === G) botTurn();
  }

  function coach(cls, san, bestSan, ev) {
    const C = CLASSES[cls];
    const bad = ['inaccuracy', 'mistake', 'blunder', 'miss'].includes(cls);
    const msg = {
      best: 'أفضل نقلة.', excellent: 'نقلة ممتازة.', good: 'نقلة جيدة.', book: 'نقلة افتتاحية معروفة.',
      inaccuracy: 'غير دقيقة.', mistake: 'خطأ.', blunder: 'خطأ فادح!', miss: 'فرصة ضائعة! البوت غلط وما عاقبته.',
    }[cls] || C.ar;
    $('#coach').innerHTML = `${classIcon(cls)}<div><b style="color:${C.color}"><bdi dir="ltr">${esc(san)}</bdi> ${esc(msg)}</b><span class="mute">${bestSan ? `الأفضل كان <bdi dir="ltr">${esc(bestSan)}</bdi>.` : ''} التقييم الحين <bdi dir="ltr">${evalText(G.me === 'w' ? ev : flipEv(ev))}</bdi> لك.</span>${bad ? '<button type="button" class="ghost sm" id="retry" style="margin-top:8px">ارجع وجرّب غيرها</button>' : ''}</div>`;
    const r = $('#retry'); if (r) r.onclick = takeback;
  }
  const flipEv = ev => (ev.mate != null ? { ...ev, mate: -ev.mate, mateWinner: ev.mateWinner === 'w' ? 'b' : ev.mateWinner === 'b' ? 'w' : ev.mateWinner } : { ...ev, cp: -ev.cp });

  async function botTurn() {
    const gen = G; const fen = G.chess.fen();
    $('#pTop').classList.add('thinking');
    const t0 = Date.now();
    const b = G.b;
    const r = await getEng().analyze(fen, { depth: b.depth, multipv: b.temp ? 5 : 1, maxTime: 3000 });
    if (gen !== G) return;
    const lines = r.lines.filter(l => l.pv?.length);
    const turn = G.chess.turn();
    const sc = lines.map(l => moverPct(l, turn));
    let pick = 0, u = null, think;
    // ١) الافتتاح: البوت يلعب اللي لعبوه خصومك الحقيقيين ضدك في نفس الموقف
    const ply = G.sans.length;
    const H = b.temp && ply < 20 ? humanMove(fen, G.me) : null;
    if (H) {
      const li = lines.findIndex(l => l.pv[0] === H.uci);
      const loss = li >= 0 ? sc[0] - sc[li] : 99;
      // البوتات الضعيفة تلعب أي شي لعبه البشر، القوية بس إذا النقلة معقولة
      if (b.elo <= 1100 || loss <= b.temp * 2) { u = H.uci; G.botLoss = li >= 0 ? loss : 0; G.human = H; think = 300 + Math.random() * 700; }
    }
    if (!u) {
      G.human = null;
      if (b.temp && lines.length > 1) {
        // ٢) نقلات «طبيعية»: البشر يردون الأكل، ويحبون الكش والأكل
        const last = ply ? G.chess.history({ verbose: true }).at(-1) : null;
        const nat = lines.map(l => {
          const c = new Chess(fen); let m; try { m = c.move({ from: l.pv[0].slice(0, 2), to: l.pv[0].slice(2, 4), promotion: l.pv[0][4] }); } catch { return 0; }
          let bonus = 0;
          if (last?.captured && m.to === last.to) bonus += 4;
          else if (m.captured) bonus += 1.5;
          if (c.inCheck()) bonus += 1;
          return b.elo <= 1300 ? bonus : bonus / 2;
        });
        if (Math.random() < b.blunder) pick = 1 + Math.floor(Math.random() * (lines.length - 1));
        else {
          const w = sc.map((s, i) => Math.exp(-(sc[0] - s - nat[i]) / b.temp)); let x = Math.random() * w.reduce((a, c) => a + c, 0);
          pick = w.findIndex(v => (x -= v) <= 0); if (pick < 0) pick = 0;
        }
        G.botLoss = sc[0] - sc[pick];
      } else G.botLoss = 0;
      u = lines[pick]?.pv[0] || r.best;
      // ٣) وقت التفكير: الرد على الأكل سريع، والمواقف اللي فيها خيارات متقاربة تاخذ وقت أطول
      const close = sc.length > 1 && sc[0] - sc[1] < 5;
      const recapture = (() => { const last = ply ? G.chess.history({ verbose: true }).at(-1) : null; return last?.captured && u.slice(2, 4) === last.to; })();
      think = recapture ? 300 + Math.random() * 400 : (close ? 1200 : 600) + Math.random() * (ply < 16 ? 900 : 2200);
      if (!b.temp) think = 400 + Math.random() * 400;
    }
    await sleep(Math.max(0, think - (Date.now() - t0)));
    if (gen !== G || !u || G.over) return;
    $('#pTop').classList.remove('thinking');
    const mv = G.chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    G.sans.push(mv.san); G.cls.push(null);
    if (G.view == null) { showCurrent(); moveSound(mv, G.chess); if (!G.chess.isGameOver()) setTimeout(() => { if (G.view == null && !G.over && G.chess.turn() === G.me) board.playPremove(); }, 30); }
    { const c = $('#coach'); if (c) { c.querySelector('.hnote')?.remove(); if (G.human) (c.querySelector(':scope > div') || c).insertAdjacentHTML('beforeend', `<p class="small mute hnote" style="margin:6px 0 0;width:100%">البوت لعب <bdi dir="ltr">${esc(mv.san)}</bdi>: نفس اللي لعبوه ضدك ${G.human.n} من ${G.human.of} خصوم في هالموقف.</p>`); } }
    drawMoves();
    if (!checkEnd()) preAnalyze();
  }

  function checkEnd() {
    const c = G.chess;
    if (!c.isGameOver()) return false;
    if (c.isCheckmate()) finish(c.turn() === G.me ? 'loss' : 'win', 'كش مات');
    else finish('draw', c.isStalemate() ? 'تعادل بالـ Stalemate' : c.isThreefoldRepetition() ? 'تعادل بالتكرار' : c.isInsufficientMaterial() ? 'تعادل: ما في قطع كافية' : 'تعادل');
    return true;
  }

  function finish(res, why) {
    if (!G.over) logAct('bot');
    G.over = true; $('#pTop').classList.remove('thinking');
    showCurrent({ interactive: false });
    setTimeout(() => play('end'), 300);
    const rec = (log[G.b.id] ||= { w: 0, d: 0, l: 0 }); rec[res[0]]++; ls.set('botlog', log);
    const mine = G.cls.filter((c, i) => c && i >= G.fromPly);
    const cnt = {}; mine.forEach(c => (cnt[c] = (cnt[c] || 0) + 1));
    const order = ['best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
    const title = { win: 'فزت! 🎉', loss: 'خسرت', draw: 'تعادل' }[res];
    $('#coach').innerHTML = `<div style="width:100%"><b style="font-size:20px">${title}</b><span class="mute">${esc(why)}${G.takebacks ? ` · رجعت ${G.takebacks} نقلات` : ''}</span>
      <table class="summary" style="margin-top:8px">${order.filter(k => cnt[k]).map(k => `<tr><td>${classIcon(k)} ${CLASSES[k].ar}</td><td class="num"><b>${cnt[k]}</b></td></tr>`).join('')}</table>
      <div class="row" style="margin-top:10px"><button type="button" id="again">العب مرة ثانية</button><button type="button" class="ghost" id="toAn">حلّلها في التحليل الحر</button></div></div>`;
    $('#again').onclick = () => start(G.start.line ? G.start : startOf(), G.b);
    $('#toAn').onclick = () => { X.S.pendingAnalysis = { line: G.sans, color: G.me }; X.go('analysis'); };
    $('#resign').textContent = 'إعداد جديد';
  }

  function hint() {
    if (!G || G.over || G.chess.turn() !== G.me) return;
    G.pre?.p.then(r => {
      const u = r.lines[0]?.pv?.[0]; if (!u || !G) return;
      G.hint++;
      board.cg.setAutoShapes(G.hint === 1 ? [{ orig: u.slice(0, 2), brush: 'yellow' }] : [{ orig: u.slice(0, 2), dest: u.slice(2, 4), brush: 'green' }]);
      if (G.hint === 1) toast('حرّك هالقطعة. اضغط تلميح مرة ثانية عشان تشوف النقلة.');
    });
  }
  function takeback() {
    if (!G) return;
    if (G.over) { G.over = false; $('#resign').textContent = 'استسلم'; }
    getEng().stop();
    // نرجع لين يكون دوري، بدون ما نرجع قبل بداية التدريب
    let n = 0;
    const myTurn = () => (G.sans.length % 2 === 0) === (G.me === 'w');
    while (G.sans.length > G.fromPly) { G.sans.pop(); G.cls.pop(); n++; if (myTurn()) break; }
    if (!n) return;
    const c = new Chess(); G.sans.forEach(s => c.move(s)); G.chess = c; G.view = null; G.takebacks++;
    G = { ...G }; // نلغي أي انتظار قديم
    showCurrent(); drawMoves();
    $('#coach').innerHTML = `<div><b>رجعنا النقلة</b><span class="mute">جرّب نقلة ثانية.</span></div>`;
    if (c.turn() !== G.me) botTurn(); else preAnalyze();
  }

  setup();
}

// ———————————————————— التكتيك من مبارياتي ————————————————————
export const THEMES = {
  all: 'كلها',
  fork: 'شوكة', pin: 'تثبيت', skewer: 'سيخ', discovered: 'هجوم مكشوف', hanging: 'قطعة معلّقة', 'trade-up': 'تبادل رابح',
  sacrifice: 'تضحية', quiet: 'نقلة هادية', material: 'كسب مادة', promotion: 'ترقية',
  mate1: 'مات في ١', mate2: 'مات في ٢', mate3: 'مات في ٣+', backrank: 'مات الصف الأخير', smothered: 'مات مخنوق',
  defend: 'دفاع', miss: 'فرص ضيعتها', endgame: 'نهاية اللعب', opening: 'الافتتاح',
};
const TH_CACHE = ls.get('puzTh2', {});
let thDirty = false;
export function puzzleList(tc) {
  const S = X.S, out = [];
  for (const g of S.games) {
    if (tc !== 'all' && g.tclass !== tc) continue;
    const r = X.lite(g.id); if (!r) continue;
    const ev = S.analyses[g.id].evals;
    for (const m of r.bad) {
      const color = m.p % 2 ? 'b' : 'w';
      if (color !== g.color || !m.b || m.e < 45) continue;
      const a = ev[m.p]; const top = a?.[0];
      const alt = a?.[1]; const second = alt && alt[3] ? alt[3].split(' ')[0] : null;
      const secondOk = second && Math.abs(moverPct({ cp: alt[0] ?? undefined, mate: alt[1] ?? undefined }, color) - m.e) <= 3;
      const pv = top?.[3] ? top[3].split(' ') : [m.b];
      const id = g.id + ':' + m.p;
      const mateFor = top && top[1] != null && ((top[1] > 0) === (color === 'w'));
      let th = TH_CACHE[id];
      if (!th) {
        th = []; try { th = detectThemes(m.f, pv, color, top); } catch {}
        if (m.c === 'miss') th.push('miss');
        if (m.c !== 'miss' && m.e < 70 && !mateFor) th.push('defend');
        if (m.p < 20) th.push('opening');
        TH_CACHE[id] = th; thDirty = true;
      }
      const P = { id, gid: g.id, ply: m.p, fen: m.f, best: m.b, alt: secondOk ? second : null, pv, played: m.s, cls: m.c, color, opp: g.opp, th, tclass: g.tclass, len: mateFor ? Math.abs(top[1]) : 1 };
      P.rating = puzzleRating(P);
      out.push(P);
    }
  }
  if (thDirty) { ls.set('puzTh2', TH_CACHE); thDirty = false; }
  return out;
}

// ———— تقييم الألغاز ووودبيكر ————
const getR = () => ls.get('puzR', { r: 1000, n: 0, hist: [] });
const weekKey = () => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
const WOOD_N = 20;
function woodSet(all, prog) {
  let W = ls.get('wood', null);
  const byId = new Map(all.map(p => [p.id, p]));
  if (W && W.wk === weekKey() && W.ids.every(id => byId.has(id))) return W;
  const R = getR().r;
  // نسبة الحل من أول مرة لكل موضوع: نركز على الأضعف
  const rate = {};
  for (const p of all) if (prog[p.id]?.done || prog[p.id]?.seen) for (const t of p.th) { const x = (rate[t] ||= { n: 0, ok: 0 }); x.n++; if (prog[p.id].first) x.ok++; }
  const weak = Object.entries(rate).filter(([t, x]) => x.n >= 3 && !['opening', 'endgame', 'miss', 'defend'].includes(t)).sort((a, b) => a[1].ok / a[1].n - b[1].ok / b[1].n).slice(0, 2).map(([t]) => t);
  const failed = all.filter(p => (prog[p.id]?.seen || prog[p.id]?.done) && !prog[p.id]?.first);
  const fresh = all.filter(p => !prog[p.id]).sort((a, b) => Math.abs(a.rating - R) - Math.abs(b.rating - R));
  const pick = [];
  const add = p => { if (p && pick.length < WOOD_N && !pick.includes(p)) pick.push(p); };
  failed.slice(0, 8).forEach(add);
  fresh.filter(p => p.th.some(t => weak.includes(t))).slice(0, 6).forEach(add);
  fresh.filter(p => !p.th.includes('quiet') || p.th.length > 2).forEach(add);
  all.forEach(add);
  // ترتيب ثابت بس مخلوط
  const h = s => { let x = 0; for (const ch of s) x = (x * 33 + ch.charCodeAt(0)) | 0; return x; };
  pick.sort((a, b) => h(a.id + weekKey()) - h(b.id + weekKey()));
  W = { wk: weekKey(), ids: pick.map(p => p.id), weak, cycles: [], cur: { i: 0, res: {}, t0: null } };
  ls.set('wood', W);
  return W;
}
const mmss = ms => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const spark = (h, w = 220, hh = 40) => {
  if (!h || h.length < 2) return '';
  const lo = Math.min(...h) - 10, hi = Math.max(...h) + 10;
  const pts = h.map((v, i) => `${((i / (h.length - 1)) * w).toFixed(1)},${(hh - ((v - lo) / (hi - lo)) * hh).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${w} ${hh}" class="spark" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="#81b64c" stroke-width="2"/></svg>`;
};

export function puzzlesView(v) {
  const S = X.S;
  const tc = X.curTc();
  const all = puzzleList(tc);
  let theme = ls.get('puzTheme', 'all'); if (!THEMES[theme]) theme = 'all';
  const mode = ls.get('puzMode', 'rated');
  const prog = ls.get('puz', {});
  let W = mode === 'wood' && all.length ? woodSet(all, prog) : null;
  const byId = new Map(all.map(p => [p.id, p]));
  const list = mode === 'theme' ? (theme === 'all' ? all : all.filter(p => p.th.includes(theme))) : mode === 'wood' ? W.ids.map(id => byId.get(id)) : all;
  if (!all.length) { v.innerHTML = `<div class="empty card"><h2>ما في ألغاز للحين</h2><p>الألغاز تنصنع من أخطائك في المباريات المحللة. حلّل كم مباراة وارجع.</p><a class="btn" href="#home">حلّل مبارياتي</a></div>`; return; }
  const stat = th => { const ps = (th === 'all' ? all : all.filter(p => p.th.includes(th))).filter(p => prog[p.id]?.done); return { n: ps.length, first: ps.filter(p => prog[p.id].first).length }; };
  v.innerHTML = `
  <div class="review">
    <div class="boardcol">
      <div class="boardwrap" id="pb"></div>
      <div class="nav" id="nav">${navButtons()}</div>
    </div>
    <div class="side">
      <div class="card">
        <h1 class="ptitle">تكتيك من مبارياتي</h1>
        <p class="mute small">مواقف حقيقية من مبارياتك ${tc === 'all' ? '' : '(' + ({ rapid: 'رابيد', blitz: 'بليتز', bullet: 'بوليت' }[tc] || '') + ') '}غلطت فيها أو ضيعت فيها فرصة. بعض الألغاز أكثر من نقلة: كمّل لين المدرب يقول خلصت.</p>
        <div class="chips" id="pmode" style="margin-bottom:10px">
          <button type="button" class="chip" data-m="rated" aria-pressed="${mode === 'rated'}">بالتقييم</button>
          <button type="button" class="chip" data-m="theme" aria-pressed="${mode === 'theme'}">بالموضوع</button>
          <button type="button" class="chip" data-m="wood" aria-pressed="${mode === 'wood'}">وودبيكر الأسبوع</button>
        </div>
        ${X.tcChips()}
        <div class="filters" id="th" ${mode === 'theme' ? '' : 'hidden'}>${Object.entries(THEMES).map(([k, t]) => { const n = k === 'all' ? all.length : all.filter(p => p.th.includes(k)).length; return n ? `<button type="button" class="chip" data-th="${k}" aria-pressed="${k === theme}">${t} <span class="cnt">${n}</span></button>` : ''; }).join('')}</div>
        <div class="meter"><i id="pm"></i></div><p class="small mute" id="pc" style="margin:6px 0 0"></p>
      </div>
      <div class="card prate" id="prate"></div>
      ${mode === 'wood' ? '<div class="card" id="wood"></div>' : ''}
      <div class="coach" id="pcoach"></div>
      <div class="row btnrow"><button type="button" class="ghost" id="hint">تلميح</button><button type="button" class="ghost" id="sol">الحل</button><button type="button" class="ghost" id="retry">أعد اللغز</button></div>
      <div class="row btnrow"><button type="button" class="ghost" id="prevP">اللغز السابق</button><button type="button" id="next">اللغز التالي</button></div>
      <div class="card"><h3>نسبة حلّك من أول محاولة</h3><div class="bars" id="thstats"></div></div>
      <p class="small"><a href="#review" id="toGame">افتح المباراة الأصلية</a></p>
    </div>
  </div>`;
  X.bindTcChips(v);
  $$('#pmode .chip').forEach(c => (c.onclick = () => { ls.set('puzMode', c.dataset.m); X.go('puzzles'); }));
  const themeTags = () => `<div style="margin-top:6px">${P.th.filter(t => THEMES[t] && !['opening', 'miss', 'defend'].includes(t)).map(t => `<span class="tag">${THEMES[t]}</span>`).join('')}</div>`;
  function drawRating(d) {
    const R = getR();
    $('#prate').innerHTML = `<div class="spread"><div><span class="small mute">تقييمك في الألغاز</span><div class="big">${R.r}${d ? ` <small class="${d > 0 ? 'win' : 'loss'}">${d > 0 ? '+' : ''}${d}</small>` : ''}</div><span class="small mute">${R.n ? `${R.n} لغز محسوب` : 'يتحسب من أول محاولة في كل لغز'}</span></div>${spark(R.hist)}</div>`;
  }
  function rate(ok) {
    if (!P || prog[P.id]?.r) return;
    const R = updateRating(getR(), P.rating, ok);
    ls.set('puzR', R);
    prog[P.id] = { ...(prog[P.id] || {}), r: true }; ls.set('puz', prog);
    drawRating(R.d);
  }
  function woodRecord(ok) {
    if (mode !== 'wood' || !P) return;
    if (W.cur.res[P.id] === undefined) { W.cur.res[P.id] = ok; ls.set('wood', W); }
    drawWood();
  }
  let woodTimer = null;
  function drawWood() {
    if (mode !== 'wood') return;
    const c = W.cur, done = Object.keys(c.res).length, ok = Object.values(c.res).filter(Boolean).length;
    const el = $('#wood'); if (!el) return;
    el.innerHTML = `<h3 style="margin:0 0 6px">وودبيكر: نفس الـ${W.ids.length} لغز طول الأسبوع</h3>
      <p class="small mute" style="margin:0 0 8px">حلها كلها، وارجع حلها مرة ثانية وثالثة. الهدف ٣ دورات قبل ${fmtWeekEnd()}، وكل دورة أسرع وأدق من اللي قبلها. ${W.weak?.length ? `ركزت على: ${W.weak.map(t => THEMES[t]).join(' و')}.` : ''}</p>
      <div class="stats3"><div><b>${W.cycles.length + 1}</b><span>الدورة</span></div><div><b>${ok}<small>/${done}</small></b><span>صح من أول مرة</span></div><div><b id="wt">${c.t0 ? mmss(Date.now() - c.t0) : '0:00'}</b><span>الوقت</span></div></div>
      ${W.cycles.length ? `<table class="summary" style="margin-top:10px"><tbody>${W.cycles.map((y, i) => `<tr><td>الدورة ${i + 1}</td><td class="num">${y.ok}/${y.n}</td><td class="num">${mmss(y.ms)}</td></tr>`).join('')}</tbody></table>` : ''}`;
    clearInterval(woodTimer);
    woodTimer = setInterval(() => { const t = $('#wt'); if (t && W.cur.t0) t.textContent = mmss(Date.now() - W.cur.t0); }, 1000);
  }
  X.cleanup(() => clearInterval(woodTimer));
  const fmtWeekEnd = () => { const d = new Date(W.wk); d.setDate(d.getDate() + 6); return `${d.getDate()}/${d.getMonth() + 1}`; };
  function pickRated() {
    const R = getR().r;
    const cand = all.map((p, i) => ({ p, i })).filter(x => !prog[x.p.id]);
    const pool = cand.length ? cand : all.map((p, i) => ({ p, i })).filter(x => !prog[x.p.id]?.first);
    if (!pool.length) return Math.floor(Math.random() * all.length);
    pool.sort((a, b) => Math.abs(a.p.rating - R) - Math.abs(b.p.rating - R));
    const near = pool.slice(0, 12);
    return near[Math.floor(Math.random() * near.length)].i;
  }
  function advance(dir = 1) {
    if (mode === 'rated') idx = pickRated();
    else if (mode === 'wood') {
      if (dir > 0) {
        if (W.cur.res[P.id] === undefined) { W.cur.res[P.id] = false; }
        W.cur.i++;
        if (W.cur.i >= W.ids.length) {
          const res = Object.values(W.cur.res);
          const cyc = { n: W.ids.length, ok: res.filter(Boolean).length, ms: Date.now() - (W.cur.t0 || Date.now()), end: Date.now() };
          W.cycles.push(cyc); W.cur = { i: 0, res: {}, t0: null };
          ls.set('wood', W);
          const prev = W.cycles[W.cycles.length - 2];
          toast(`خلصت الدورة ${W.cycles.length}: ${cyc.ok}/${cyc.n} في ${mmss(cyc.ms)}${prev ? (cyc.ms < prev.ms ? ' · أسرع من قبل 👏' : '') : ''}`);
        }
        ls.set('wood', W);
      } else W.cur.i = Math.max(0, W.cur.i - 1);
      idx = W.cur.i;
    } else idx = (idx + dir + list.length) % list.length;
    load();
  }
  $$('#th .chip').forEach(c => (c.onclick = () => { ls.set('puzTheme', c.dataset.th); X.go('puzzles'); }));
  const drawStats = () => {
    $('#thstats').innerHTML = Object.keys(THEMES).filter(k => k !== 'all').map(k => { const s = stat(k); return s.n ? `<div class="bar"><span>${THEMES[k]}</span><div class="meter"><i style="width:${pct(s.first, s.n)}%"></i></div><span class="v">${pct(s.first, s.n)}%</span></div>` : ''; }).join('') || '<p class="mute small">حل كم لغز عشان تطلع النسب.</p>';
  };
  if (!list.length) { $('#pcoach').innerHTML = '<div><b>ما في ألغاز بهالنوع</b></div>'; drawStats(); return; }
  const board = new Board($('#pb'), { ...S.prefs, evalbar: true }, { onUserMove: tryMove });
  board.setEvalBar(null, true);
  // التقييم يطلع بعد الحل بس (قبلها يعطيك الجواب)
  const puzEval = () => { const t = S.analyses[P.gid]?.evals?.[P.ply]?.[0]; if (t) board.setEvalBar({ cp: t[0] ?? undefined, mate: t[1] ?? undefined, mateWinner: t[2] ?? undefined }); };
  let idx = mode === 'wood' ? W.cur.i : mode === 'rated' ? pickRated() : list.findIndex(p => !prog[p.id]?.done); if (idx < 0) idx = 0;
  let P, hist, cur, status, step, tries, expect, gen = 0;
  // hist: [{fen, last:[from,to], san, cls}]
  const eng = () => X.getLive();

  function counter() {
    const s = stat(theme);
    $('#pm').style.width = pct(s.n, list.length) + '%';
    if (mode === 'wood') { const d = Object.keys(W.cur.res).length; $('#pm').style.width = pct(d, W.ids.length) + '%'; $('#pc').textContent = `اللغز ${W.cur.i + 1} من ${W.ids.length} في هالدورة`; return; }
    $('#pc').textContent = mode === 'rated' ? `صعوبة هاللغز تقريباً ${P?.rating ?? '—'} · حليت ${s.n} من ${list.length}` : `اللغز ${idx + 1} من ${list.length} · حليت ${s.n} · من أول محاولة ${s.first}`;
  }
  function load() {
    gen++; P = list[idx]; status = 'play'; step = 0; tries = 0; expect = null; board.setEvalBar(null, true);
    if (mode === 'wood' && !W.cur.t0) { W.cur.t0 = Date.now(); ls.set('wood', W); }
    const g = S.games.find(x => x.id === P.gid);
    const c = new Chess(); for (let i = 0; i < P.ply - 1 && g; i++) c.move(g.sans[i]);
    const prevFen = c.fen(); let opp = null;
    try { opp = g && P.ply > 0 ? c.move(g.sans[P.ply - 1]) : null; } catch {}
    hist = [];
    if (opp && fenKey(c.fen()) === fenKey(P.fen)) hist.push({ fen: prevFen }, { fen: P.fen, last: [opp.from, opp.to], san: opp.san });
    else hist.push({ fen: P.fen });
    cur = 0;
    board._shown = false; board.flip(P.color === 'w' ? 'white' : 'black');
    render(true);
    if (hist.length > 1) setTimeout(() => { if (cur === 0 && status === 'play') { cur = 1; render(); moveSound(opp, new Chess(P.fen)); } }, 600);
    else cur = 0;
    const tags = `<span class="tag">صعوبة ${P.rating}</span>`;
    $('#pcoach').innerHTML = `<div><b>دورك تلعب بـ${sideAr(P.color)}</b><span class="mute">في المباراة ضد ${esc(P.opp)} لعبت <bdi dir="ltr">${esc(P.played)}</bdi> (${CLASSES[P.cls].ar}). وش الأفضل؟</span><div style="margin-top:6px">${tags}</div></div>`;
    counter(); drawStats(); drawRating(); drawWood();
    // نجهز تحليل الموقف من الحين
    expect = null;
  }
  function render(instant) {
    const h = hist[cur];
    const live = cur === hist.length - 1 && status === 'play';
    board.show(h.fen, { lastMove: h.last, interactive: live, onlyColor: P.color === 'w' ? 'white' : 'black', instant, icon: h.cls ? { sq: h.last[1], cls: h.cls } : undefined });
  }
  function nav(k) {
    if (k === 'flip') { board.flip(); return render(); }
    cur = Math.max(0, Math.min(hist.length - 1, k === 'first' ? 0 : k === 'prev' ? cur - 1 : k === 'next' ? cur + 1 : hist.length - 1));
    render();
  }
  $('#nav').onclick = e => { const k = e.target.closest('button')?.dataset.k; if (k) nav(k); };
  bindNavKeys(nav);

  // الحلول المقبولة في الخطوة الحالية
  async function accepted(fen) {
    if (step === 0) return { moves: [P.best, P.alt].filter(Boolean), best: P.best };
    const r = await eng().analyze(fen, { depth: 14, multipv: 2, maxTime: 3000 });
    const top = r.lines[0], sc = r.lines.map(l => moverPct(l, P.color));
    return { moves: r.lines.filter((l, i) => sc[0] - sc[i] <= 3).map(l => l.pv[0]), best: top?.pv?.[0] };
  }
  async function tryMove(m) {
    if (status !== 'play' || cur !== hist.length - 1) return;
    const my = gen; const fen = hist[cur].fen;
    const u = uciOf(m);
    const acc = expect && expect.fen === fen ? await expect.p : await accepted(fen);
    if (my !== gen) return;
    const ok = acc.moves.includes(u) || acc.moves.some(x => x.length === 5 && x.slice(0, 4) === u.slice(0, 4) && m.promotion === 'q');
    const c = new Chess(fen); const mv = c.move(m.san);
    if (!ok) {
      tries++; setTimeout(() => play('wrong'), 100); rate(false); woodRecord(false);
      board.show(c.fen(), { lastMove: [mv.from, mv.to], interactive: false, icon: { sq: mv.to, cls: 'mistake' } });
      $('#pcoach').innerHTML = `${classIcon('mistake')}<div><b style="color:#f59b4e"><bdi dir="ltr">${esc(m.san)}</bdi> مو هي</b><span class="mute">جرب مرة ثانية.</span></div>`;
      setTimeout(() => { if (my === gen) render(); }, 700);
      return;
    }
    hist.push({ fen: c.fen(), last: [mv.from, mv.to], san: mv.san, cls: 'best' }); cur = hist.length - 1;
    status = 'wait'; render();
    // الخصم يرد، ونشوف هل في نقلة إجبارية بعدها
    let reply = null;
    if (!c.isGameOver() && step < 2) {
      if (step === 0 && u === P.pv[0] && P.pv[1]) reply = P.pv[1];
      else { const r = await eng().analyze(c.fen(), { depth: 14, maxTime: 2500 }); reply = r.lines[0]?.pv?.[0]; }
    }
    if (my !== gen) return;
    let more = false, nextFen = null;
    if (reply) {
      const c2 = new Chess(c.fen());
      try { c2.move({ from: reply.slice(0, 2), to: reply.slice(2, 4), promotion: reply[4] }); nextFen = c2.fen(); } catch {}
      if (nextFen && !c2.isGameOver()) {
        const r = await eng().analyze(nextFen, { depth: 14, multipv: 2, maxTime: 3000 });
        if (my !== gen) return;
        const sc = r.lines.map(l => moverPct(l, P.color));
        more = r.lines.length > 1 && sc[0] - sc[1] >= 15 && sc[0] >= 55; // فيه نقلة وحدة بس تكمّل الفكرة
        if (more) {
          const mvr = new Chess(c.fen()).move({ from: reply.slice(0, 2), to: reply.slice(2, 4), promotion: reply[4] });
          setTimeout(() => play('correct'), 80);
          $('#pcoach').innerHTML = `${classIcon('best')}<div><b style="color:#81b64c">صح! <bdi dir="ltr">${esc(m.san)}</bdi></b><span class="mute">كمّل… الخصم رد <bdi dir="ltr">${esc(mvr.san)}</bdi>.</span></div>`;
          await sleep(500); if (my !== gen) return;
          hist.push({ fen: nextFen, last: [mvr.from, mvr.to], san: mvr.san }); cur = hist.length - 1;
          step++; status = 'play';
          expect = { fen: nextFen, p: Promise.resolve({ moves: r.lines.filter((l, i) => sc[0] - sc[i] <= 3).map(l => l.pv[0]), best: r.lines[0].pv[0] }) };
          render(); moveSound(mvr, new Chess(nextFen));
          return;
        }
      }
    }
    // خلص اللغز
    status = 'done';
    setTimeout(() => play('correct'), 80);
    const first = tries === 0 && !prog[P.id]?.seen;
    prog[P.id] = { ...(prog[P.id] || {}), done: true, first, tries: tries + 1 }; ls.set('puz', prog);
    rate(first); woodRecord(first); logAct('puz'); puzEval();
    $('#pcoach').innerHTML = `${classIcon('best')}<div><b style="color:#81b64c">صح! خلصت اللغز</b><span class="mute">${first ? 'من أول محاولة 👏' : `بعد ${tries + 1} محاولات.`} استخدم الأسهم عشان تراجع النقلات.</span>${themeTags()}</div>`;
    render(); counter(); drawStats();
  }
  $('#hint').onclick = async () => {
    if (status !== 'play') return;
    prog[P.id] = { ...(prog[P.id] || {}), seen: true }; ls.set('puz', prog); rate(false); woodRecord(false);
    const lf = hist[hist.length - 1].fen; const a = expect && expect.fen === lf ? await expect.p : await accepted(lf);
    cur = hist.length - 1; render();
    board.cg.setAutoShapes([{ orig: a.best.slice(0, 2), brush: 'yellow' }]);
  };
  $('#sol').onclick = async () => {
    if (status !== 'play') return;
    prog[P.id] = { ...(prog[P.id] || {}), seen: true }; ls.set('puz', prog); rate(false); woodRecord(false);
    const fen = hist[hist.length - 1].fen;
    const a = expect && expect.fen === fen ? await expect.p : await accepted(fen);
    cur = hist.length - 1; render();
    board.cg.setAutoShapes([{ orig: a.best.slice(0, 2), dest: a.best.slice(2, 4), brush: 'green' }]);
    const san = pvToSan(fen, [a.best], 1)[0];
    puzEval();
    $('#pcoach').innerHTML = `${classIcon('best')}<div><b>الحل: <bdi dir="ltr">${esc(san)}</bdi></b><span class="mute">العبها على اللوحة عشان تكمّل.</span>${themeTags()}</div>`;
  };
  $('#retry').onclick = load;
  $('#next').onclick = () => advance(1);
  $('#prevP').onclick = () => advance(-1);
  if (mode === 'rated') $('#prevP').hidden = true;
  $('#toGame').onclick = e => { e.preventDefault(); X.openGame(P.gid); };
  load();
}
