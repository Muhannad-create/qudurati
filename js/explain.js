// شرح الأخطاء بالكلام: قطعة معلّقة، شوكة، كش مات، فرصة ضائعة
import { Chess } from '../vendor/chess.js';
import { pvToSan, moverPct, evalText } from './review.js';

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const PIECE_AR = { p: 'البيدق', n: 'الحصان', b: 'الفيل', r: 'القلعة', q: 'الوزير', k: 'الملك' };
const other = c => (c === 'w' ? 'b' : 'w');
const net = (c, color) => { let s = 0; for (const row of c.board()) for (const q of row) if (q) s += (q.color === color ? 1 : -1) * VAL[q.type]; return s; };
const mv = (c, u) => { try { return c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { return null; } };
const sanLine = (fen, pv, n) => pvToSan(fen, pv, n).join(' ');

// يمشي على خط المحرك ويقيس أكبر خسارة/ربح مادي لـ color (بعد ما يرد الطرف الثاني)
function swing(fen, pv, color, plies = 5) {
  const c = new Chess(fen); const m0 = net(c, color);
  let worst = 0, best = 0, firstCap = null, moves = [];
  for (let i = 0; i < Math.min(plies, pv.length); i++) {
    const m = mv(c, pv[i]); if (!m) break;
    moves.push(m);
    if (m.captured && !firstCap) firstCap = m;
    const d = net(c, color) - m0;
    // نقيس بعد رد الخصم بس (عشان الأكل المتبادل ما يخدعنا)
    if (c.turn() === color || i === pv.length - 1) { worst = Math.min(worst, d); best = Math.max(best, d); }
  }
  return { worst, best, firstCap, moves, end: c };
}

// كم قطعة تهاجم هالنقلة (للشوكة)
function forkTargets(fen, m) {
  const c = new Chess(fen); const x = mv(c, m.from + m.to + (m.promotion || '')); if (!x) return [];
  const me = x.color, them = other(me);
  // نخلي الدور لنا مرة ثانية عشان نشوف وش نقدر ناكل من المربع الجديد
  const f = c.fen().split(' '); f[1] = me; f[3] = '-';
  let t; try { t = new Chess(f.join(' ')); } catch { return []; }
  return t.moves({ square: m.to, verbose: true }).filter(y => y.captured && (VAL[y.captured] >= 3 || y.captured === 'k') && y.color === me).map(y => y.captured).concat(c.inCheck() ? ['k'] : []);
}

export const forMe = (ev, color) => (color === 'w' || !ev ? ev : ev.mate != null ? { ...ev, mate: -ev.mate, mateWinner: ev.mateWinner === 'w' ? 'b' : ev.mateWinner === 'b' ? 'w' : ev.mateWinner } : { ...ev, cp: -ev.cp });
const lossWord = (v, cap) => (cap && VAL[cap] === Math.abs(v) ? PIECE_AR[cap] : Math.abs(v) >= 8 ? 'مادة كبيرة' : Math.abs(v) >= 5 ? 'مادة (تقريباً قلعة)' : Math.abs(v) >= 3 ? 'قطعة' : Math.abs(v) === 2 ? 'بيدقين' : 'بيدق');
const mateIn = (ev, color) => ev && ev.mate != null && ev.mate !== 0 && ((ev.mate > 0) === (color === 'w')) ? Math.abs(ev.mate) : null;

/**
 * يشرح نقلة غلط.
 * m: نقلة من المراجعة (fenBefore, uci, san, color, bestUci)
 * before: تقييم الموقف قبل النقلة {lines:[...]}، after: بعد النقلة
 * يرجع { why: [جمل], best: نص }
 */
export function explainMistake(m, before, after) {
  const why = [];
  const me = m.color, them = other(me);
  const fenAfter = (() => { const c = new Chess(m.fenBefore); mv(c, m.uci); return c.fen(); })();
  const a0 = after?.lines?.[0], b0 = before?.lines?.[0];

  // 1) وش صار بسبب نقلتك
  const mt = mateIn(a0, them);
  if (mt) why.push(`بعد ${m.san} الخصم عنده كش مات في ${mt}: ${sanLine(fenAfter, a0.pv, mt * 2 - 1)}.`);
  else if (a0?.pv?.length) {
    const s = swing(fenAfter, a0.pv, me);
    if (s.worst <= -2) {
      const first = s.moves[0];
      const cap = s.firstCap;
      // خسارة مباشرة بعد أول رد (مو تبادل): نقارن بالموقف قبل نقلتك
      const c1 = new Chess(fenAfter); mv(c1, a0.pv[0]);
      const direct = net(c1, me) - net(new Chess(m.fenBefore), me) <= -2;
      if (first && first.captured && direct && first.to === m.uci.slice(2, 4)) {
        why.push(`حطيت ${PIECE_AR[first.captured]} على ${first.to} بدون حماية، والخصم يلعب ${first.san}.`);
      } else if (first && first.captured && direct) {
        // هل كانت القطعة اللي تحركت تحمي هالمربع؟
        const c0 = new Chess(m.fenBefore);
        const wasGuarded = c0.isAttacked(first.to, me);
        const c1 = new Chess(fenAfter);
        const nowGuarded = c1.isAttacked(first.to, me);
        const movedT = new Chess(m.fenBefore).get(m.uci.slice(0, 2))?.type;
        if (wasGuarded && !nowGuarded) why.push(`${PIECE_AR[movedT] || 'القطعة'} اللي حركته كان يحمي ${PIECE_AR[first.captured]} على ${first.to}. بعد ما تحرك، الخصم يلعب ${first.san}.`);
        else why.push(`تركت ${PIECE_AR[first.captured]} على ${first.to} بدون حماية، والخصم يلعب ${first.san}.`);
      } else if (first) {
        const ft = forkTargets(fenAfter, first);
        if (ft.length >= 2) why.push(`الخصم يلعب ${first.san} ويهاجم ${[...new Set(ft)].map(t => PIECE_AR[t]).join(' و')} مع بعض (شوكة)، ويكسب مادة.`);
        else why.push(`بعد ${m.san} الخصم يلعب ${sanLine(fenAfter, a0.pv, 3)} ويكسب ${lossWord(s.worst, cap?.captured)}.`);
      } else if (first) why.push(`بعد ${m.san} الخصم يلعب ${sanLine(fenAfter, a0.pv, 3)} ويكسب ${lossWord(s.worst, cap?.captured)}.`);
    }
  }

  // 2) وش فاتك
  let best = '';
  if (m.bestUci && m.bestUci !== m.uci && b0?.pv?.length) {
    const bestSan = pvToSan(m.fenBefore, [m.bestUci], 1)[0];
    const mm = mateIn(b0, me);
    if (mm) best = `كان عندك كش مات في ${mm}: ${sanLine(m.fenBefore, b0.pv, mm * 2 - 1)}.`;
    else {
      const s = swing(m.fenBefore, b0.pv, me);
      const first = s.moves[0];
      if (s.best >= 2 && first) {
        if (first.captured) {
          const c0 = new Chess(m.fenBefore);
          const guarded = c0.isAttacked(first.to, them);
          best = guarded ? `كان تقدر تكسب مادة بـ ${bestSan} (${sanLine(m.fenBefore, b0.pv, 3)}).` : `الخصم ترك ${PIECE_AR[first.captured]} على ${first.to} بدون حماية. كان تلعب ${bestSan}.`;
        } else {
          const ft = forkTargets(m.fenBefore, first);
          best = ft.length >= 2 ? `كان عندك ${bestSan}: شوكة على ${[...new Set(ft)].map(t => PIECE_AR[t]).join(' و')}.` : `كان تقدر تكسب مادة بـ ${bestSan} (${sanLine(m.fenBefore, b0.pv, 3)}).`;
        }
      } else best = `الأفضل كان ${bestSan}، والخطة: ${sanLine(m.fenBefore, b0.pv, 4)}.`;
    }
  }
  if (!why.length && a0 && b0) {
    const d = Math.round(moverPct(b0, me) - moverPct(a0, me));
    const s = a0.pv?.length ? swing(fenAfter, a0.pv, me, 9) : null;
    const lose = s && s.worst <= -2 ? ` ويكسب ${s.worst <= -8 ? 'الوزير' : s.worst <= -4 ? 'قطعة' : 'مادة'} مع الوقت` : '';
    if (d >= 5 && a0.pv?.length) why.push(`بعد ${m.san} الخصم عنده ${sanLine(fenAfter, a0.pv, 4)}${lose}. فرصك نزلت ${d}%.`);
    else if (d >= 5) why.push(`النقلة نزّلت فرصك ${d}% (التقييم لك من ${evalText(forMe(b0, me))} إلى ${evalText(forMe(a0, me))}).`);
  }
  return { why, best };
}

// كيف تعاقب غلطة الخصم: أفضل رد لك بعد نقلته
export function punish(m, after) {
  const a0 = after?.lines?.[0]; if (!a0?.pv?.length) return null;
  const c = new Chess(m.fenBefore); mv(c, m.uci); const fen = c.fen();
  const me = other(m.color);
  const san = pvToSan(fen, [a0.pv[0]], 1)[0];
  const mm = mateIn(a0, me);
  if (mm) return { uci: a0.pv[0], san, text: `كان عندك كش مات في ${mm}: ${sanLine(fen, a0.pv, mm * 2 - 1)}.` };
  const s = swing(fen, a0.pv, me);
  const first = s.moves[0];
  if (first?.captured && !new Chess(fen).isAttacked(first.to, m.color)) return { uci: a0.pv[0], san, text: `${PIECE_AR[first.captured]} على ${first.to} صار بدون حماية. العقاب: ${san}.` };
  if (first && !first.captured) { const ft = forkTargets(fen, first); if (ft.length >= 2) return { uci: a0.pv[0], san, text: `العقاب: ${san}، شوكة على ${[...new Set(ft)].map(t => PIECE_AR[t]).join(' و')}.` }; }
  if (s.best >= 2) return { uci: a0.pv[0], san, text: `العقاب: ${sanLine(fen, a0.pv, 3)} وتكسب مادة.` };
  return { uci: a0.pv[0], san, text: `أفضل رد: ${sanLine(fen, a0.pv, 4)}.` };
}
