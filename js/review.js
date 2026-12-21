// منطق المراجعة: نسبة الفوز، تصنيف النقلات، الدقة، المراحل
// يشتغل في المتصفح وفي Node (نفس الكود) عشان التحليل يكون واحد في المكانين.
import { Chess } from '../vendor/chess.js';

export const CLASSES = {
  brilliant:  { ar: 'عبقرية',          en: 'Brilliant',  sym: '!!', color: '#1baca6' },
  great:      { ar: 'رائعة · الحركة الوحيدة', en: 'Great / Only move', sym: '!', color: '#5b8bb4' },
  best:       { ar: 'الأفضل',          en: 'Best',       sym: '★', color: '#81b64c' },
  excellent:  { ar: 'ممتازة',          en: 'Excellent',  sym: '✓', color: '#98bc4b' },
  good:       { ar: 'جيدة',            en: 'Good',       sym: '✓', color: '#77915f' },
  book:       { ar: 'افتتاحية (كتاب)', en: 'Book',       sym: 'B', color: '#a88865' },
  forced:     { ar: 'إجبارية',          en: 'Forced',     sym: '→', color: '#8e8c89' },
  inaccuracy: { ar: 'غير دقيقة',       en: 'Inaccuracy', sym: '?!', color: '#f0c02f' },
  mistake:    { ar: 'خطأ',             en: 'Mistake',    sym: '?', color: '#f59b4e' },
  miss:       { ar: 'فرصة ضائعة',       en: 'Miss',       sym: '✕', color: '#ff7769' },
  blunder:    { ar: 'خطأ فادح',        en: 'Blunder',    sym: '??', color: '#e8432f' },
};
export const CLASS_ORDER = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
export const BAD = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

// تقييم بالسنتي-بيدق من منظور الأبيض → نسبة فوز الأبيض 0..100
export function winPct(ev) {
  if (!ev) return 50;
  if (ev.mate != null) return ev.mate > 0 ? 100 : ev.mate < 0 ? 0 : (ev.mateWinner === 'w' ? 100 : 0);
  const cp = Math.max(-2000, Math.min(2000, ev.cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}
export const moverPct = (ev, color) => (color === 'w' ? winPct(ev) : 100 - winPct(ev));

export function evalText(ev) {
  if (!ev) return '';
  if (ev.mate != null) return ev.mate === 0 ? (ev.mateWinner === 'w' ? '1-0' : '0-1') : (ev.mate > 0 ? 'M' : '-M') + Math.abs(ev.mate);
  const v = ev.cp / 100;
  return (v > 0 ? '+' : '') + v.toFixed(Math.abs(v) >= 10 ? 0 : 1);
}

export const fenKey = fen => fen.split(' ').slice(0, 4).join(' ');

export function material(chess) {
  let w = 0, b = 0, np = 0;
  for (const row of chess.board()) for (const sq of row) if (sq) {
    const v = VAL[sq.type];
    if (sq.color === 'w') w += v; else b += v;
    if (sq.type !== 'p' && sq.type !== 'k') np += v;
  }
  return { w, b, np };
}

// مرحلة اللعب: افتتاح / وسط / نهاية
export function phaseOf(ply, np, inBook) {
  if (np <= 14) return 'end';
  if (inBook || ply < 20) return 'open';
  return 'mid';
}

// تبادل القطع على مربع (SEE مبسط): كم يكسب اللي عليه الدور لو بدأ الأكل على sq
function see(chess, sq, depth = 0) {
  if (depth > 8) return 0;
  const target = chess.get(sq);
  if (!target) return 0;
  const caps = chess.moves({ verbose: true }).filter(m => m.to === sq && m.captured);
  if (!caps.length) return 0;
  caps.sort((a, b) => VAL[a.piece] - VAL[b.piece] || (a.piece === 'k') - (b.piece === 'k'));
  const m = caps[0];
  chess.move(m);
  const gain = (VAL[m.captured] || 0) - see(chess, sq, depth + 1);
  chess.undo();
  return Math.max(0, gain);
}

// هل النقلة تضحية؟ الخصم يقدر يكسب مادة على مربع القطعة اللي تحركت (أو بعد الكش)
function isSacrifice(after, move) {
  if (move.promotion) return false;
  const piece = after.get(move.to);
  if (!piece || piece.type === 'k' || VAL[piece.type] < 3) return false;
  const captured = move.captured ? VAL[move.captured] : 0;
  const c = new Chess(after.fen());
  const theirGain = see(c, move.to);
  return theirGain - captured >= 1;
}

/**
 * يصنّف نقلات المباراة.
 * sans: نقلات المباراة، evals: لكل موقف (n+1) { lines:[{cp|mate, pv:[uci]}] } من منظور الأبيض
 * book: كائن مواقف الافتتاحيات (fenKey → 0 أو [eco,name])
 */
export function classifyGame(sans, evals, book, startFen) {
  const c = new Chess(startFen);
  const moves = [];
  let inBook = true, opening = null;
  for (let i = 0; i < sans.length; i++) {
    const color = c.turn();
    const before = c.fen();
    const legal = c.moves().length;
    const mv = c.move(sans[i]);
    if (!mv) break;
    const uci = mv.from + mv.to + (mv.promotion || '');
    const key = fenKey(c.fen());
    const { np } = material(c);
    const E0 = evals[i], E1 = evals[i + 1];
    const best = E0?.lines?.[0], second = E0?.lines?.[1], after = E1?.lines?.[0];
    const bestUci = best?.pv?.[0];
    const epBest = moverPct(best, color);
    let epPlayed = uci === bestUci ? epBest : moverPct(after, color);
    const loss = Math.max(0, epBest - epPlayed) / 100; // خسارة النقاط المتوقعة 0..1
    const epSecond = second ? moverPct(second, color) : null;
    const wasBook = inBook && book && key in book;
    if (wasBook && book[key]) opening = book[key];
    if (!wasBook) inBook = false;

    let cls;
    if (wasBook) cls = 'book';
    else if (legal === 1) cls = 'forced';
    else if (uci === bestUci || loss <= 0.0001) cls = 'best';
    else if (loss <= 0.02) cls = 'excellent';
    else if (loss <= 0.05) cls = 'good';
    else if (loss <= 0.10) cls = 'inaccuracy';
    else if (loss <= 0.20) cls = 'mistake';
    else cls = 'blunder';

    // نقلة عبقرية: تضحية صحيحة (الأفضل أو قريبة جداً منه) ووضعك بعدها مو خاسر
    if ((cls === 'best' || cls === 'excellent') && epPlayed >= 50 && (epBest < 97 || best?.mate != null) && isSacrifice(c, mv)) cls = 'brilliant';
    // رائعة / الحركة الوحيدة: الأفضل، وثاني أفضل نقلة أسوأ بكثير
    else if (cls === 'best' && !c.isCheckmate() && epSecond != null && (epBest - epSecond) >= 20 && epSecond <= 60 && epPlayed >= 35) {
      const prev = moves[i - 1];
      const trivialRecapture = prev && prev.captured && prev.to === mv.to && mv.captured;
      if (!trivialRecapture) cls = 'great';
    }
    // فرصة ضائعة: الخصم غلط وأنت ما استغليت
    const prev = moves[i - 1];
    if ((cls === 'mistake' || cls === 'blunder' || cls === 'inaccuracy') && prev && (prev.cls === 'mistake' || prev.cls === 'blunder' || prev.cls === 'miss') && epBest >= 70 && epPlayed < epBest - 10) cls = 'miss';
    else if ((cls === 'mistake' || cls === 'blunder') && best?.mate > 0 === (color === 'w') && best?.mate != null && epPlayed >= 50) cls = 'miss'; // فوّت كش مات

    // دقة النقلة (صيغة شائعة مبنية على تغيّر نسبة الفوز)
    const acc = cls === 'book' || cls === 'forced' ? 100 : Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * Math.max(0, epBest - epPlayed)) - 3.1669));

    moves.push({
      ply: i, color, san: mv.san, uci, from: mv.from, to: mv.to, captured: mv.captured, fenBefore: before, fen: c.fen(),
      cls, loss, epBest, epPlayed, acc, bestUci, phase: phaseOf(i, np, wasBook), check: c.inCheck(), mate: c.isCheckmate(),
    });
  }
  const sum = { w: summary(moves, 'w'), b: summary(moves, 'b') };
  return { moves, sum, opening };
}

function summary(moves, color) {
  const mine = moves.filter(m => m.color === color);
  const counts = Object.fromEntries(CLASS_ORDER.map(k => [k, 0]));
  for (const m of mine) if (counts[m.cls] != null) counts[m.cls]++;
  const phases = {};
  for (const ph of ['open', 'mid', 'end']) {
    const ms = mine.filter(m => m.phase === ph && m.cls !== 'book' && m.cls !== 'forced');
    phases[ph] = ms.length ? { acc: accuracy(ms), n: ms.length, bad: ms.filter(m => m.cls === 'mistake' || m.cls === 'blunder' || m.cls === 'miss').length } : null;
  }
  const scored = mine.filter(m => m.cls !== 'book' && m.cls !== 'forced');
  return { counts, acc: scored.length ? accuracy(scored) : null, phases };
}

// دقة المباراة: معدل بين المتوسط العادي والمتوسط التوافقي (يعاقب الأخطاء الكبيرة)
export function accuracy(ms) {
  const a = ms.map(m => m.acc);
  const mean = a.reduce((s, x) => s + x, 0) / a.length;
  const harm = a.length / a.reduce((s, x) => s + 1 / Math.max(x, 5), 0);
  return (mean + harm) / 2;
}

// تحويل سطر محرك UCI إلى SAN
export function pvToSan(fen, pv, max = 8) {
  const c = new Chess(fen), out = [];
  for (const u of pv.slice(0, max)) {
    try {
      const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      if (!m) break; out.push(m.san);
    } catch { break; }
  }
  return out;
}

// نص يشرح النقلة
export function explain(m) {
  if (!m) return '';
  const name = CLASSES[m.cls]?.ar || '';
  const best = m.bestUci && m.bestUci !== m.uci ? pvToSan(m.fenBefore, [m.bestUci], 1)[0] : null;
  switch (m.cls) {
    case 'brilliant': return `${m.san} نقلة عبقرية: تضحية صحيحة.`;
    case 'great': return `${m.san} رائعة: الحركة الوحيدة الجيدة في هذا الموقف.`;
    case 'best': return `${m.san} هي أفضل نقلة.`;
    case 'book': return `${m.san} نقلة معروفة في الافتتاحيات.`;
    case 'forced': return `${m.san} إجبارية، ما في غيرها.`;
    case 'miss': return `${m.san} فرصة ضائعة.${best ? ` كان عندك ${best}.` : ''}`;
    default: return `${m.san} ${name}.${best ? ` الأفضل كان ${best}.` : ''}`;
  }
}

// نسخة خفيفة من المراجعة (للإحصائيات والألغاز) عشان ما نعيد التصنيف لكل المباريات كل مرة
const CODE = { brilliant: 'B', great: 'G', best: 'S', excellent: 'E', good: 'O', book: 'K', forced: 'F', inaccuracy: 'I', mistake: 'M', miss: 'X', blunder: 'L' };
const DECODE = Object.fromEntries(Object.entries(CODE).map(([k, v]) => [v, k]));
export function toLite(r, startColor = 'w') {
  return {
    sum: r.sum, c: r.moves.map(m => CODE[m.cls]).join(''), ph: r.moves.map(m => m.phase[0]).join(''),
    ep: r.moves.map(m => Math.round(m.epPlayed)), eb: r.moves.map(m => Math.round(m.epBest)),
    bad: r.moves.filter(m => m.cls === 'blunder' || m.cls === 'mistake' || m.cls === 'miss').map(m => ({ p: m.ply, f: m.fenBefore, b: m.bestUci, s: m.san, c: m.cls, e: Math.round(m.epBest) })),
  };
}
const PHASE = { o: 'open', m: 'mid', e: 'end' };
export function fromLite(L) {
  const moves = [...L.c].map((ch, i) => ({ ply: i, color: i % 2 ? 'b' : 'w', cls: DECODE[ch], phase: PHASE[L.ph[i]], epPlayed: L.ep[i], epBest: L.eb[i] }));
  return { sum: L.sum, moves, bad: L.bad };
}
