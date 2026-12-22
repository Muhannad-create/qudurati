// كشف نوع التكتيك من خط الحل + تقدير صعوبة اللغز
import { Chess } from '../vendor/chess.js';

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const other = c => (c === 'w' ? 'b' : 'w');
const SQ = [...'abcdefgh'].flatMap(f => [1, 2, 3, 4, 5, 6, 7, 8].map(r => f + r));
const mv = (c, u) => { try { return c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { return null; } };
const mat = (c, color) => { let s = 0; for (const row of c.board()) for (const q of row) if (q && q.type !== 'k') s += (q.color === color ? 1 : -1) * VAL[q.type]; return s; };
const pieces = (c, color) => SQ.map(sq => ({ sq, p: c.get(sq) })).filter(x => x.p && x.p.color === color);

const DIRS = { b: [[1, 1], [1, -1], [-1, 1], [-1, -1]], r: [[1, 0], [-1, 0], [0, 1], [0, -1]] };
DIRS.q = [...DIRS.b, ...DIRS.r];
// المربعات اللي تهاجمها القطعة اللي على sq (حساب مباشر، أسرع من attackers)
const KN = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const KG = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const at = (f, r) => (f >= 0 && f < 8 && r >= 1 && r <= 8 ? String.fromCharCode(97 + f) + r : null);
function attacked(c, sq) {
  const me = c.get(sq); if (!me) return [];
  const f = sq.charCodeAt(0) - 97, r = +sq[1], out = [];
  if (me.type === 'n' || me.type === 'k') for (const [df, dr] of me.type === 'n' ? KN : KG) { const s = at(f + df, r + dr); if (s) out.push(s); }
  else if (me.type === 'p') { const d = me.color === 'w' ? 1 : -1; for (const df of [-1, 1]) { const s = at(f + df, r + d); if (s) out.push(s); } }
  else for (const [df, dr] of DIRS[me.type]) { let ff = f + df, rr = r + dr, s; while ((s = at(ff, rr))) { out.push(s); if (c.get(s)) break; ff += df; rr += dr; } }
  return out;
}
// القطع اللي تهاجمها القطعة اللي على sq
function targets(c, sq) {
  const me = c.get(sq); if (!me) return [];
  return attacked(c, sq).map(s => ({ sq: s, p: c.get(s) })).filter(x => x.p && x.p.color !== me.color);
}
const defended = (c, sq, color) => c.attackers(sq, color).length > 0;

// تثبيت أو سيخ على خط القطعة الطويلة
function rays(c, sq) {
  const me = c.get(sq); if (!me || !DIRS[me.type]) return [];
  const out = [];
  for (const [df, dr] of DIRS[me.type]) {
    let f = sq.charCodeAt(0) - 97 + df, r = +sq[1] + dr; const hit = [];
    while (f >= 0 && f < 8 && r >= 1 && r <= 8 && hit.length < 2) {
      const s = String.fromCharCode(97 + f) + r, p = c.get(s);
      if (p) hit.push({ sq: s, p });
      f += df; r += dr;
    }
    if (hit.length === 2 && hit[0].p.color !== me.color && hit[1].p.color !== me.color) out.push(hit);
  }
  return out;
}

/**
 * fen: الموقف قبل الحل، pv: خط المحرك (uci)، color: لون الحل، ev: تقييم السطر الأول [cp, mate]
 * يرجع مفاتيح المواضيع
 */
export function detectThemes(fen, pv, color, ev) {
  const th = new Set();
  const c = new Chess(fen);
  const them = other(color);
  const mateN = ev && ev[1] != null && ((ev[1] > 0) === (color === 'w')) ? Math.abs(ev[1]) : null;
  if (mateN) th.add(mateN === 1 ? 'mate1' : mateN === 2 ? 'mate2' : 'mate3');
  // نهاية اللعب: مادة قليلة
  const nonPawn = SQ.reduce((s, sq) => { const p = c.get(sq); return s + (p && p.type !== 'p' && p.type !== 'k' ? VAL[p.type] : 0); }, 0);
  if (nonPawn <= 14) th.add('endgame');

  const m0 = mat(c, color);
  const first = pv[0] ? new Chess(fen) : null;
  let fm = null;
  if (first) {
    const before = new Chess(fen);
    fm = mv(first, pv[0]);
    if (fm) {
      // قطعة معلّقة: تاكل قطعة بدون حماية
      if (fm.captured && VAL[fm.captured] >= 3 && !defended(before, fm.to, them)) th.add('hanging');
      if (fm.captured && VAL[fm.captured] >= 3 && VAL[fm.captured] > VAL[fm.piece] && defended(before, fm.to, them)) th.add('trade-up');
      if (fm.promotion) th.add('promotion');
      var quietFirst = !fm.captured && !first.inCheck();
    }
  }
  // نمشي على نقلات الحل (حقك بس) ونشوف وش يصير
  const c2 = new Chess(fen);
  let afterReply = null, endGain = 0;
  for (let i = 0; i < Math.min(pv.length, 7); i++) {
    const beforeFen = c2.fen();
    const m = mv(c2, pv[i]); if (!m) break;
    const mine = i % 2 === 0;
    if (i === 1) afterReply = mat(c2, color) - m0;
    if (!mine) endGain = mat(c2, color) - m0;
    if (!mine) continue;
    if (m.promotion) th.add('promotion');
    // شوكة: القطعة اللي تحركت تهاجم قطعتين قيمتهم أكبر منها أو مو محمية
    const tg = targets(c2, m.to).filter(x => x.p.type === 'k' || VAL[x.p.type] > VAL[m.piece] || (VAL[x.p.type] >= 3 && !defended(c2, x.sq, them)));
    if (tg.length >= 2 && !(i > 0 && th.has('fork'))) th.add('fork');
    // تثبيت / سيخ
    for (const [a, b] of rays(c2, m.to)) {
      if (i > 2 || VAL[a.p.type] < 3) continue;
      if (b.p.type === 'k' || VAL[b.p.type] > VAL[a.p.type] && VAL[b.p.type] >= 5) th.add('pin');
      else if ((a.p.type === 'k' || a.p.type === 'q') && VAL[b.p.type] >= 3) th.add('skewer');
    }
    // هجوم مكشوف: قطعة ثانية (مو اللي تحركت) صارت تهاجم الملك أو قطعة كبيرة
    const pre = new Chess(beforeFen);
    for (const own of pieces(c2, color)) {
      if (own.sq === m.to || !DIRS[own.p.type]) continue;
      const nowT = targets(c2, own.sq).filter(x => x.p.type === 'k' || VAL[x.p.type] >= 5);
      const preT = new Set(targets(pre, own.sq).map(x => x.sq));
      if (nowT.some(x => !preT.has(x.sq))) { th.add('discovered'); break; }
    }
    if (c2.isCheckmate()) {
      const k = pieces(c2, them).find(x => x.p.type === 'k').sq;
      const back = them === 'w' ? '1' : '8';
      if (k[1] === back && (m.piece === 'r' || m.piece === 'q') && m.to[1] === back) th.add('backrank');
      if (m.piece === 'n') th.add('smothered');
    }
  }
  // تضحية: تخسر مادة في البداية والخط يكسب
  const wins = mateN || endGain >= 2;
  if (afterReply != null && afterReply <= -2 && (mateN || endGain >= afterReply + 3)) th.add('sacrifice');
  // نقلة هادية (بدون أكل ولا كش) وبعدها تكسب مادة أو تكش مات
  if (typeof quietFirst !== 'undefined' && quietFirst && wins) th.add('quiet');
  if (wins && !mateN && ![...th].some(t => ['fork', 'pin', 'skewer', 'discovered', 'hanging', 'trade-up', 'promotion', 'sacrifice'].includes(t))) th.add('material');
  return [...th];
}

// تقدير صعوبة اللغز (تقييم تقريبي على نفس سلّم chess.com)
export function puzzleRating(p) {
  const t = new Set(p.th);
  let r = 950;
  if (t.has('mate1')) r -= 250;
  if (t.has('mate2')) r += 150;
  if (t.has('mate3')) r += 400;
  if (t.has('hanging')) r -= 200;
  if (t.has('trade-up')) r -= 50;
  if (t.has('fork')) r += 50;
  if (t.has('pin')) r += 120;
  if (t.has('skewer')) r += 120;
  if (t.has('discovered')) r += 180;
  if (t.has('sacrifice')) r += 280;
  if (t.has('quiet')) r += 220;
  if (t.has('defend')) r += 180;
  if (t.has('promotion')) r += 40;
  if (t.has('endgame')) r += 60;
  if (t.has('backrank')) r -= 60;
  if (t.has('smothered')) r += 100;
  // كل ما كان الخط أطول (أكثر من نقلة)، أصعب
  r += Math.min(4, Math.max(0, (p.len || 1) - 1)) * 120;
  // تذبذب بسيط ثابت لكل لغز عشان ما يتكدسون على نفس الرقم
  let h = 0; for (const ch of p.id) h = (h * 31 + ch.charCodeAt(0)) | 0;
  r += (Math.abs(h) % 81) - 40;
  return Math.max(500, Math.min(2300, Math.round(r / 10) * 10));
}

// تقييمك في الألغاز (Elo): ينحسب أول محاولة لكل لغز بس
export function updateRating(R, pr, ok) {
  const K = R.n < 20 ? 48 : R.n < 60 ? 32 : 20;
  const E = 1 / (1 + 10 ** ((pr - R.r) / 400));
  const d = Math.round(K * ((ok ? 1 : 0) - E));
  return { r: Math.max(400, R.r + d), n: R.n + 1, d, hist: [...(R.hist || []), R.r + d].slice(-120) };
}
