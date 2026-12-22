// المرحلة 2: شجرة افتتاحياتي (رابيد بس) + بطاقات تكرار متباعد
import { Chess } from '../vendor/chess.js';
import { $, $$, esc, ls, pct, toast, fmtDate, logAct } from './util.js';
import { Board, classIcon } from './board.js';
import { play, moveSound } from './sound.js';
import { CLASSES, moverPct, fenKey, pvToSan } from './review.js';
import { getBook } from './data.js';
import { navButtons, bindNavKeys } from './train.js';

let X = null;
export const initOpenings = ctx => { X = ctx; };

const MAX_PLY = 20;          // أول ١٠ نقلات
const DAY = 864e5;
const BOXES = [0, 1, 3, 7, 16, 35]; // أيام بين كل مراجعة
const NEW_PER_DAY = 10;
const NOTA = /((?:\.{3})?[A-Za-z0-9][A-Za-z0-9.+#=\-'’]*(?:\s+(?:\.{3})?[A-Za-z0-9][A-Za-z0-9.+#=\-'’]*)*)/;
const nota = t => String(t ?? '').split(NOTA).map((x, i) => (i % 2 ? `<bdi dir="ltr">${esc(x)}</bdi>` : esc(x))).join('');
const cgColor = c => (c === 'w' ? 'white' : 'black');
const sideAr = c => (c === 'w' ? 'الأبيض' : 'الأسود');
const uciOf = m => m.from + m.to + (m.promotion || '');
const lineText = (sans, start = 0) => sans.map((s, i) => { const p = start + i; return p % 2 === 0 ? `${p / 2 + 1}.${s}` : i === 0 ? `${(p + 1) / 2}...${s}` : s; }).join(' ');
const unLine = l => (l ? { cp: l[0] ?? undefined, mate: l[1] ?? undefined, mateWinner: l[2] ?? undefined, pv: l[3] ? l[3].split(' ') : [] } : null);
const bookName = fen => { const b = getBook()?.[fenKey(fen)]; return Array.isArray(b) ? b[1] : null; };
const inBook = fen => getBook()?.[fenKey(fen)] !== undefined;

// ———————————————————— بناء الشجرة ————————————————————
let CACHE = null;
function build() {
  const S = X.S;
  const games = S.games.filter(g => g.tclass === 'rapid');
  const sig = games.length + ':' + Object.keys(S.analyses).length;
  if (CACHE?.sig === sig) return CACHE;
  const trees = { w: new Map(), b: new Map() };
  for (const g of games) {
    const a = S.analyses[g.id];
    if (a && !a.lite) X.lite(g.id);
    const T = trees[g.color];
    const c = new Chess();
    const score = g.res === 'win' ? 1 : g.res === 'draw' ? 0.5 : 0;
    const path = [];
    for (let i = 0; i < Math.min(MAX_PLY, g.sans.length); i++) {
      const before = c.fen(), k = fenKey(before);
      let mv; try { mv = c.move(g.sans[i]); } catch { break; }
      if (!mv) break;
      let node = T.get(k);
      if (!node) T.set(k, (node = { k, fen: before, ply: i, path: path.slice(), n: 0, s: 0, moves: {}, ev: null, last: 0 }));
      node.n++; node.s += score; node.last = Math.max(node.last, g.end || 0);
      if (a?.evals?.[i] && (!node.ev || node.evDepthGame == null)) { node.ev = a.evals[i]; node.evDepthGame = g.id; }
      const mine = (i % 2 === 0) === (g.color === 'w');
      const m = (node.moves[mv.san] ||= { san: mv.san, uci: uciOf(mv), n: 0, s: 0, loss: 0, ln: 0, cls: {}, child: fenKey(c.fen()), mine, games: [] });
      m.n++; m.s += score; m.games.push(g.id);
      if (a?.lite && mine) {
        m.loss += Math.max(0, (a.lite.eb[i] ?? 0) - (a.lite.ep[i] ?? 0)); m.ln++;
        const ch = a.lite.c[i]; m.cls[ch] = (m.cls[ch] || 0) + 1;
        if (Math.max(0, (a.lite.eb[i] ?? 0) - (a.lite.ep[i] ?? 0)) >= 5) (m.errs ||= []).push({ gid: g.id, end: g.end });
      }
      path.push(mv.san);
    }
  }
  CACHE = { sig, trees, cards: makeCards(trees) };
  return CACHE;
}

// أفضل نقلة + النقلات المقبولة (ضمن ٣٪ من الأفضل) من تحليل الموقف
function engineInfo(node, color) {
  if (!node?.ev?.length) return null;
  const lines = node.ev.map(unLine).filter(l => l?.pv?.length);
  if (!lines.length) return null;
  const top = moverPct(lines[0], color);
  return { best: lines[0].pv[0], line: lines[0], ok: lines.filter(l => top - moverPct(l, color) <= 3).map(l => l.pv[0]), top };
}

// ———————————————————— البطاقات ————————————————————
function makeCards(trees) {
  const cards = [];
  for (const color of ['w', 'b']) {
    for (const node of trees[color].values()) {
      const myTurn = (node.ply % 2 === 0) === (color === 'w');
      if (!myTurn || node.ply === 0) continue; // أول نقلة بالأبيض اختيار شخصي
      const E = engineInfo(node, color); if (!E) continue;
      const moves = Object.values(node.moves).sort((a, b) => b.n - a.n);
      const top = moves[0];
      const errs = moves.filter(m => !E.ok.includes(m.uci) && m.ln && m.loss / m.ln >= 5);
      const errN = errs.reduce((s, m) => s + (m.errs?.length || 0), 0);
      // بطاقة: موقف يتكرر عليك (مرتين وأكثر)، أو موقف غلطت فيه
      // نتخطى المواقف اللي ثابتة عندك من زمان (تلعب الصح ٨٠٪ من المرات)
      const settled = E.ok.includes(top.uci) && top.n / node.n >= 0.8;
      if (!errN && (node.n < 3 || settled)) continue;
      // غلطة في موقف ما تكرر: نخليها بس إذا كانت كبيرة (١٠٪ وأكثر) وفي أول ٨ نقلات، أو صارت في آخر ٦٠ يوم
      const maxLoss = Math.max(0, ...errs.map(m => m.loss / m.ln));
      const recent = errs.some(m => (m.errs || []).some(e => Date.now() - (e.end || 0) < 60 * DAY));
      if (errN && node.n < 2 && !recent && (maxLoss < 10 || node.ply > 15)) continue;
      const lastErr = Math.max(0, ...errs.flatMap(m => (m.errs || []).map(e => e.end || 0)));
      const bestSan = pvToSan(node.fen, [E.best], 1)[0];
      const avgLoss = top.ln ? top.loss / top.ln : 0;
      cards.push({
        key: color + '|' + node.k, color, fen: node.fen, ply: node.ply, path: node.path, n: node.n,
        best: E.best, bestSan, ok: E.ok, pv: E.line.pv, errs, errN, lastErr,
        top, avgLoss, topOk: E.ok.includes(top.uci),
        weight: errN * 10 + (E.ok.includes(top.uci) ? 0 : node.n * avgLoss) + node.n,
        name: bookName(node.fen),
      });
    }
  }
  return cards.sort((a, b) => b.weight - a.weight);
}

const srsGet = () => ls.get('srs', {});
const today = () => new Date().toDateString();
function deck(cards) {
  const st = srsGet(), now = Date.now();
  const due = cards.filter(c => st[c.key] && st[c.key].due <= now).sort((a, b) => st[a.key].due - st[b.key].due);
  const newDone = ls.get('srsNew', { d: '', n: 0 });
  const left = Math.max(0, NEW_PER_DAY - (newDone.d === today() ? newDone.n : 0));
  // الجديدة: الغلطات اللي تتكرر أول، والغلطات الجديدة (آخر أسبوعين) لها أولوية
  const pri = c => c.weight + (Date.now() - c.lastErr < 14 * DAY ? 15 : 0);
  const fresh = cards.filter(c => !st[c.key]).sort((a, b) => pri(b) - pri(a));
  const learned = cards.filter(c => (st[c.key]?.box || 0) >= 3).length;
  return { due, fresh, newList: fresh.slice(0, left), left, learned, total: cards.length, st };
}
export function dueCount() {
  if (!X || !X.S.games.length) return 0;
  const d = deck(build().cards); return d.due.length + d.newList.length;
}

// ———————————————————— الصفحة ————————————————————
export function openingsView(v) {
  const S = X.S;
  if (!S.games.some(g => g.tclass === 'rapid')) { v.innerHTML = `<div class="empty card"><h2>ما في مباريات رابيد</h2><p>الصفحة تنبني من مبارياتك الرابيد المحللة.</p></div>`; return; }
  const tab = ls.get('opTab', 'train');
  v.innerHTML = `
  <div class="review">
    <div class="boardcol">
      <div class="boardwrap" id="ob"></div>
      <div class="nav" id="nav">${navButtons()}</div>
    </div>
    <div class="side">
      <div class="card">
        <h1 class="ptitle">افتتاحياتي</h1>
        <p class="mute small" style="margin:0 0 10px">مبنية من مبارياتك الرابيد بس. كل غلطة افتتاح جديدة في مباراة محللة تنضاف هني بروحها.</p>
        <div class="chips" id="otab">
          <button type="button" class="chip" data-t="train" aria-pressed="${tab === 'train'}">تدريب اليوم</button>
          <button type="button" class="chip" data-t="tree" aria-pressed="${tab === 'tree'}">شجرة الافتتاحيات</button>
        </div>
      </div>
      <div id="obody"></div>
    </div>
  </div>`;
  $$('#otab .chip').forEach(c => (c.onclick = () => { ls.set('opTab', c.dataset.t); X.go('openings'); }));
  const T = build();
  if (tab === 'tree') treeView(T); else trainView(T);
}

// ———————————————————— الشجرة ————————————————————
function treeView(T) {
  const S = X.S;
  let color = ls.get('opColor', 'w');
  let path = ls.get('opPath:' + color, []);
  const board = new Board($('#ob'), { ...S.prefs, evalbar: true }, { onUserMove: userMove });
  board.setEvalBar(null, true);
  board.flip(cgColor(color));
  let fens;
  function walk() {
    const c = new Chess(); fens = [c.fen()];
    const ok = [];
    for (const s of path) { try { c.move(s); ok.push(s); fens.push(c.fen()); } catch { break; } }
    path = ok;
  }
  function draw(instant) {
    walk();
    ls.set('opPath:' + color, path);
    const fen = fens[fens.length - 1];
    const node = T.trees[color].get(fenKey(fen));
    const myTurn = (path.length % 2 === 0) === (color === 'w');
    let lm; if (path.length) { const c = new Chess(fens[fens.length - 2]); const m = c.move(path[path.length - 1]); lm = [m.from, m.to]; }
    const E = node ? engineInfo(node, color) : null;
    const arrows = E ? [{ orig: E.best.slice(0, 2), dest: E.best.slice(2, 4), brush: 'green' }] : [];
    board.show(fen, { lastMove: lm, arrows, instant });
    board.setEvalBar(E ? E.line : null, !E);
    let name = null; for (let i = fens.length - 1; i >= 0 && !name; i--) name = bookName(fens[i]);
    const moves = node ? Object.values(node.moves).sort((a, b) => b.n - a.n) : [];
    const scoreCls = s => (s >= 55 ? 'win' : s <= 45 ? 'loss' : '');
    const rows = moves.map(m => {
      const sc = Math.round((m.s / m.n) * 100);
      const loss = m.ln ? m.loss / m.ln : null;
      const isBest = E && E.ok.includes(m.uci);
      const tags = [isBest ? '<span class="ktag ok">الأفضل</span>' : '', m.mine && loss != null && loss >= 5 && !isBest ? `<span class="ktag no">تخسر ${Math.round(loss)}%</span>` : ''].join('');
      return `<button type="button" class="trow" data-san="${esc(m.san)}"><b><bdi dir="ltr">${esc(m.san)}</bdi></b><span class="tags">${tags}</span><span class="num">${m.n}</span><span class="num ${scoreCls(sc)}">${sc}%</span></button>`;
    }).join('');
    const top = moves[0];
    let advice = '';
    if (E && myTurn && top) {
      const bestSan = pvToSan(fen, [E.best], 1)[0];
      const topLoss = top.ln ? top.loss / top.ln : 0;
      if (!E.ok.includes(top.uci) && topLoss >= 5) advice = `<div class="coach"><div><b style="color:${CLASSES.mistake.color}">هني تغلط</b><span>تلعب ${nota(top.san)} (${top.n} مرات) وتخسر تقريباً ${Math.round(topLoss)}% كل مرة. الأفضل ${nota(bestSan)}: ${nota(lineText(pvToSan(fen, E.line.pv, 5), path.length))}</span></div></div>`;
      else if (E.ok.includes(top.uci)) advice = `<div class="coach"><div><b style="color:${CLASSES.best.color}">هني تلعب صح</b><span>${nota(top.san)} هي نقلة المحرك. كمّل.</span></div></div>`;
      else advice = `<div class="coach"><div><b>نقلة المحرك هني</b><span>${nota(bestSan)}: ${nota(lineText(pvToSan(fen, E.line.pv, 5), path.length))}</span></div></div>`;
    } else if (E && top) {
      advice = `<div class="coach"><div><b>دور الخصم</b><span>أكثر شي يلعبون ${nota(top.san)}. لو لعبوا أحسن شي: ${nota(pvToSan(fen, [E.best], 1)[0])}.</span></div></div>`;
    }
    $('#obody').innerHTML = `
      <div class="card">
        <div class="chips" id="ocol" style="margin-bottom:10px">
          <button type="button" class="chip" data-c="w" aria-pressed="${color === 'w'}">بالأبيض</button>
          <button type="button" class="chip" data-c="b" aria-pressed="${color === 'b'}">بالأسود</button>
        </div>
        <p style="margin:0 0 4px;font-weight:700">${name ? `<bdi dir="ltr">${esc(name)}</bdi>` : 'البداية'}</p>
        <div class="crumbs" id="crumbs">${path.length ? path.map((s, i) => `<button type="button" data-i="${i + 1}">${i % 2 === 0 ? `<span class="mute">${i / 2 + 1}.</span>` : ''}<bdi dir="ltr">${esc(s)}</bdi></button>`).join('') : '<span class="mute small" dir="rtl">اضغط على نقلة تحت، أو حرّك على اللوحة.</span>'}</div>
        <p class="small mute" style="margin:8px 0 0">${node ? `وصلت هالموقف <b>${node.n}</b> مرات · نتيجتك <b class="${scoreCls(node.s / node.n * 100)}">${Math.round(node.s / node.n * 100)}%</b> · ${myTurn ? 'دورك' : 'دور الخصم'}` : 'ما وصلت هالموقف في مبارياتك الرابيد.'}</p>
      </div>
      ${advice}
      ${rows ? `<div class="card tree"><div class="trow th"><span>النقلة</span><span></span><span class="num">مرات</span><span class="num">نتيجتك</span></div>${rows}</div>` : ''}
      <div class="row btnrow">
        <button type="button" class="ghost" id="toAn">افتحه في التحليل الحر</button>
        <button type="button" id="trainHere">تدرّب على هالخط</button>
      </div>`;
    $$('#ocol .chip').forEach(c => (c.onclick = () => { color = c.dataset.c; ls.set('opColor', color); path = ls.get('opPath:' + color, []); board.flip(cgColor(color)); board._shown = false; draw(true); }));
    $('#crumbs').onclick = e => { const b = e.target.closest('[data-i]'); if (b) { path = path.slice(0, +b.dataset.i); board._shown = false; draw(); } };
    $$('.trow[data-san]').forEach(b => (b.onclick = () => { const c = new Chess(fen); const m = c.move(b.dataset.san); moveSound(m, c); path = [...path, b.dataset.san]; draw(); }));
    $('#toAn').onclick = () => { S.pendingAnalysis = { line: path.slice(), color }; X.go('analysis'); };
    $('#trainHere').onclick = () => { ls.set('opFilter', { color, path: path.slice() }); ls.set('opTab', 'train'); X.go('openings'); };
  }
  function userMove(mv) { path = [...path, mv.san]; draw(); }
  function nav(k) {
    if (k === 'flip') { board.flip(); return; }
    if (k === 'first') path = [];
    else if (k === 'prev') path = path.slice(0, -1);
    else if (k === 'next' || k === 'last') {
      // يمشي مع أكثر نقلة متكررة
      for (let i = 0; i < (k === 'last' ? 30 : 1); i++) {
        walk(); const node = T.trees[color].get(fenKey(fens[fens.length - 1]));
        const top = node && Object.values(node.moves).sort((a, b) => b.n - a.n)[0];
        if (!top) break; path = [...path, top.san];
      }
    }
    board._shown = k === 'next' || k === 'prev'; draw();
  }
  $('#nav').onclick = e => { const k = e.target.closest('button')?.dataset.k; if (k) nav(k); };
  bindNavKeys(nav);
  draw(true);
}

// ———————————————————— التدريب (تكرار متباعد) ————————————————————
function trainView(T) {
  const S = X.S;
  const filter = ls.get('opFilter', null);
  const pool = filter ? T.cards.filter(c => c.color === filter.color && filter.path.every((s, i) => c.path[i] === s)) : T.cards;
  const D = deck(pool);
  // مع الفلتر: كل بطاقات الخط (مو بس المستحقة)
  let queue = filter ? [...D.due, ...pool.filter(c => !D.due.includes(c))].slice(0, 20) : [...D.due, ...D.newList];
  const board = new Board($('#ob'), { ...S.prefs, evalbar: true }, { onUserMove: tryMove });
  board.setEvalBar(null, true);
  const cardEval = () => { const E = engineInfo(T.trees[C.color].get(fenKey(C.fen)), C.color); if (E) board.setEvalBar(E.line); };
  let C = null, hist = [], cur = 0, state = 'idle', tries = 0, done = 0, firstOk = 0, gen = 0;
  const total = queue.length;
  const st = srsGet();

  const head = () => `
    <div class="card">
      ${filter ? `<p style="margin:0 0 8px"><span class="ktag">خط: <bdi dir="ltr">${esc(lineText(filter.path) || (filter.color === 'w' ? 'بالأبيض' : 'بالأسود'))}</bdi></span> <button type="button" class="ghost sm" id="clrF">كل الخطوط</button></p>` : ''}
      <div class="stats3">
        <div><b>${D.due.length}</b><span>مستحقة اليوم</span></div>
        <div><b>${D.newList.length}</b><span>جديدة اليوم</span></div>
        <div><b>${D.learned}<small>/${D.total}</small></b><span>ثابتة في راسك</span></div>
      </div>
      <div class="meter" style="margin-top:10px"><i id="om" style="width:0%"></i></div>
      <p class="small mute" id="oc" style="margin:6px 0 0"></p>
    </div>
    <div class="coach" id="ocoach"></div>
    <div class="row btnrow" id="obtns"></div>`;
  $('#obody').innerHTML = head() + `<details class="card" style="margin-top:12px"><summary style="cursor:pointer;font-weight:700">كيف يشتغل التدريب؟</summary><p class="small">كل بطاقة موقف من مبارياتك الرابيد ودورك تلعب. إذا حليتها صح من أول مرة، ترجع لك بعد ١ ثم ٣ ثم ٧ ثم ١٦ ثم ٣٥ يوم. إذا غلطت، ترجع من الصفر. كل يوم ${NEW_PER_DAY} بطاقات جديدة بالأكثر، والأولوية لأحدث غلطاتك.</p></details>`;
  if ($('#clrF')) $('#clrF').onclick = () => { ls.set('opFilter', null); X.go('openings'); };

  function counter() {
    $('#om').style.width = pct(done, total) + '%';
    $('#oc').textContent = total ? `البطاقة ${Math.min(done + 1, total)} من ${total} · صح من أول مرة ${firstOk}` : '';
  }
  function buttons(html) { $('#obtns').innerHTML = html; }

  function load() {
    gen++; tries = 0; state = 'play'; board.setEvalBar(null, true);
    C = queue[0];
    if (!C) return finished();
    board._shown = false; board.flip(cgColor(C.color));
    // نوريك آخر نقلتين قبل الموقف عشان تعرف وين أنت
    const c = new Chess(); hist = [{ fen: c.fen() }];
    for (const s of C.path) { const m = c.move(s); hist.push({ fen: c.fen(), last: [m.from, m.to], san: m.san }); }
    cur = Math.max(0, hist.length - 2);
    render(true);
    const g = gen;
    if (hist.length > 1) setTimeout(() => { if (g === gen && state === 'play') { cur = hist.length - 1; render(); const h = hist[cur]; const cc = new Chess(hist[cur - 1].fen); const m = cc.move(h.san); moveSound(m, cc); } }, 500);
    const s = st[C.key];
    const isNew = !s;
    const recentErr = C.lastErr && Date.now() - C.lastErr < 14 * DAY;
    const errTxt = C.errN ? `غلطت هني ${C.errN} ${C.errN === 1 ? 'مرة' : 'مرات'}${C.lastErr ? `، آخرها ${fmtDate(C.lastErr)}` : ''}.` : `وصلت هالموقف ${C.n} مرات.`;
    $('#ocoach').innerHTML = `<div><b>دورك بـ${sideAr(C.color)}: وش تلعب؟</b><span>${nota(lineText(C.path))}</span><span class="small mute" style="display:block;margin-top:4px">${C.name ? `<bdi dir="ltr">${esc(C.name)}</bdi> · ` : ''}${errTxt}</span><div style="margin-top:6px">${isNew ? '<span class="ktag">جديدة</span>' : `<span class="ktag">مراجعة · صندوق ${s.box}</span>`}${recentErr ? '<span class="ktag no">غلطة جديدة</span>' : ''}</div></div>`;
    buttons(`<button type="button" class="ghost" id="ohint">تلميح</button><button type="button" class="ghost" id="oshow">ما أعرف، وريني</button>`);
    $('#ohint').onclick = () => { if (state !== 'play') return; tries++; cur = hist.length - 1; render(); board.cg.setAutoShapes([{ orig: C.best.slice(0, 2), brush: 'yellow' }]); };
    $('#oshow').onclick = () => { if (state !== 'play') return; tries = 9; wrong(null); };
    counter();
  }
  function render(instant) {
    const h = hist[cur];
    const live = cur === hist.length - 1 && (state === 'play' || state === 'redo');
    board.show(h.fen, { lastMove: h.last, interactive: live, onlyColor: cgColor(C.color), instant });
  }
  async function tryMove(mv, chess) {
    if (state !== 'play' && state !== 'redo') return;
    const uci = uciOf(mv);
    if (state === 'redo') {
      if (uci === C.best || C.ok.includes(uci)) { play('correct'); state = 'answered'; showAnswer(true); }
      else { play('wrong'); toast('النقلة اللي على اللوحة بالسهم الأخضر'); setTimeout(() => render(), 500); }
      return;
    }
    let good = C.ok.includes(uci), loss = 0;
    if (!good) {
      // يمكن نقلة ثانية زينة: نسأل المحرك
      state = 'check';
      $('#ocoach').querySelector('b').textContent = 'أشيك على نقلتك…';
      const g = gen;
      const eng = X.getLive(); eng.stop();
      const r = await eng.analyze(chess.fen(), { depth: 13, maxTime: 2000 });
      if (g !== gen) return;
      const ref = engineInfo(T.trees[C.color].get(fenKey(C.fen)), C.color);
      loss = Math.max(0, (ref?.top ?? 50) - moverPct(r.lines[0], C.color));
      good = loss <= 3;
      state = 'play';
    }
    if (good) { play('correct'); grade(tries === 0); state = 'answered'; showAnswer(false, uci !== C.best ? mv.san : null); }
    else wrong(mv, loss);
  }
  function wrong(mv, loss) {
    if (mv) play('wrong');
    grade(false);
    state = 'redo';
    cur = hist.length - 1; render();
    board.cg.setAutoShapes([{ orig: C.best.slice(0, 2), dest: C.best.slice(2, 4), brush: 'green' }]);
    const played = C.top && !C.topOk && C.avgLoss >= 5 ? `<span class="why">في مبارياتك تلعب ${nota(C.top.san)} (${C.top.n} مرات) وتخسر تقريباً ${Math.round(C.avgLoss)}%.</span>` : '';
    $('#ocoach').innerHTML = `${mv ? classIcon('mistake') : ''}<div><b style="color:${mv ? CLASSES.mistake.color : 'inherit'}">${mv ? `مو ${nota(mv.san)}${loss ? ` (−${Math.round(loss)}%)` : ''}` : 'الجواب'}</b><span class="why best">الصح ${nota(C.bestSan)}: ${nota(lineText(pvToSan(C.fen, C.pv, 5), C.ply))}</span>${played}<span class="mute">العب ${nota(C.bestSan)} على اللوحة عشان تثبت في راسك.</span></div>`;
    buttons(`<button type="button" class="ghost" id="oskip">التالي</button>`);
    $('#oskip').onclick = next;
  }
  let graded = false;
  function grade(ok) {
    if (graded) return; graded = true; logAct('srs');
    const s = st[C.key] || { box: 0, ok: 0, bad: 0 };
    const wasNew = !st[C.key];
    if (ok) { s.box = Math.min(BOXES.length - 1, s.box + 1); s.ok++; firstOk++; }
    else { s.box = 0; s.bad++; }
    s.due = Date.now() + (ok ? BOXES[s.box] * DAY - 3600e3 : 10 * 60e3);
    s.last = Date.now();
    st[C.key] = s; ls.set('srs', st);
    if (wasNew) { const nd = ls.get('srsNew', { d: '', n: 0 }); ls.set('srsNew', nd.d === today() ? { d: nd.d, n: nd.n + 1 } : { d: today(), n: 1 }); }
    // الغلط يرجع آخر الجلسة
    if (!ok) queue.push(C);
  }
  function showAnswer(afterRedo, altSan) {
    cardEval();
    const s = st[C.key];
    const nextIn = s.box ? `ترجع لك بعد ${BOXES[s.box]} ${BOXES[s.box] === 1 ? 'يوم' : 'أيام'}` : 'بترجع لك آخر الجلسة';
    $('#ocoach').innerHTML = `${classIcon('best')}<div><b style="color:${CLASSES.best.color}">${afterRedo ? 'تمام، ثبّتها' : altSan ? 'نقلة زينة' : 'صح!'}</b>${altSan ? `<span>${nota(altSan)} مقبولة، والمحرك يفضّل ${nota(C.bestSan)}.</span>` : ''}<span class="why best">الخطة: ${nota(lineText(pvToSan(C.fen, C.pv, 5), C.ply))}</span><span class="small mute">${nextIn}.</span></div>`;
    buttons(`<button type="button" id="onext">التالي</button>`);
    $('#onext').onclick = next; $('#onext').focus();
  }
  function next() { queue.shift(); graded = false; done++; load(); }
  function finished() {
    state = 'idle';
    const D2 = deck(T.cards);
    const nextDue = Object.values(srsGet()).map(s => s.due).filter(d => d > Date.now()).sort((a, b) => a - b)[0];
    $('#ocoach').innerHTML = `<div><b>${total ? 'خلصت تدريب اليوم' : 'ما عندك شي اليوم'}</b><span>${total ? `حليت ${firstOk} من ${total} من أول مرة. ` : ''}${D2.learned} بطاقة ثابتة في راسك من ${D2.total}.${nextDue ? ` المراجعة الجاية ${fmtDate(nextDue)}.` : ''}</span></div>`;
    buttons(`<a class="btn ghost" href="#openings" id="toTree">شوف الشجرة</a>${D2.fresh.length ? `<button type="button" id="more">زيدني ${Math.min(10, D2.fresh.length)} جديدة</button>` : ''}`);
    $('#toTree').onclick = e => { e.preventDefault(); ls.set('opTab', 'tree'); X.go('openings'); };
    if ($('#more')) $('#more').onclick = () => { ls.set('srsNew', { d: today(), n: Math.max(0, (ls.get('srsNew', {}).n || 0) - 10) }); X.go('openings'); };
    board.show(new Chess().fen(), { interactive: false });
    counter();
  }
  function nav(k) {
    if (!C) return;
    if (k === 'flip') { board.flip(); return render(); }
    cur = Math.max(0, Math.min(hist.length - 1, k === 'first' ? 0 : k === 'prev' ? cur - 1 : k === 'next' ? cur + 1 : hist.length - 1));
    render();
  }
  $('#nav').onclick = e => { const k = e.target.closest('button')?.dataset.k; if (k) nav(k); };
  bindNavKeys(nav);
  const key = e => { if (e.key === 'Enter' && state === 'answered') next(); };
  addEventListener('keydown', key); X.cleanup(() => removeEventListener('keydown', key));
  load();
}

// نقلة «بشرية» للبوت: وش لعبوا خصومك الحقيقيين (رابيد) في نفس الموقف ضدك
// userColor: لونك أنت. يرجع { san, n, of } أو null
export function humanMove(fen, userColor) {
  if (!X || !X.S.games.length) return null;
  const node = build().trees[userColor]?.get(fenKey(fen));
  if (!node) return null;
  const opp = Object.values(node.moves).filter(m => !m.mine);
  const tot = opp.reduce((s, m) => s + m.n, 0);
  if (!tot) return null;
  let x = Math.random() * tot;
  for (const m of opp) if ((x -= m.n) <= 0) return { san: m.san, uci: m.uci, n: m.n, of: tot };
  return null;
}
