// متى تغلط؟ أخطاءك حسب رقم النقلة، وقت اليوم، الساعة، وترتيب المباراة في الجلسة (رابيد بس)
const ERR = new Set(['M', 'X', 'L']);
const SKIP = new Set(['K', 'F']);

const HOURS = [
  ['الصبح', 5, 12], ['الظهر', 12, 17], ['العصر والمغرب', 17, 21], ['الليل', 21, 25], ['بعد نص الليل', 25, 29],
];
const MOVES = [[1, 10], [11, 20], [21, 30], [31, 40], [41, 999]];
const CLOCK = [['أكثر من نص الوقت', 0.5, 9], ['ربع لنص', 0.25, 0.5], ['١٠٪ لربع', 0.1, 0.25], ['أقل من ١٠٪', -1, 0.1]];

const mk = label => ({ label, moves: 0, errs: 0, games: 0, score: 0, acc: 0, accN: 0 });
const rate = b => (b.moves ? (b.errs / b.moves) * 100 : null);

export function computeWhen(games, liteOf) {
  const byMove = MOVES.map(([a, b]) => mk(b > 900 ? `${a}+` : `${a}–${b}`));
  const byHour = HOURS.map(([l]) => mk(l));
  const byClock = CLOCK.map(([l]) => mk(l));
  const bySess = ['أول مباراة', 'الثانية', 'الثالثة', 'الرابعة وفوق'].map(mk);
  const sorted = [...games].sort((a, b) => a.end - b.end);
  let prevEnd = 0, idx = 0, n = 0;
  for (const g of sorted) {
    // جلسة: مباريات ورا بعض بفرق أقل من ٤٥ دقيقة
    idx = g.end - prevEnd < 45 * 60e3 ? idx + 1 : 0; prevEnd = g.end;
    const L = liteOf(g); if (!L) continue;
    n++;
    const sc = g.res === 'win' ? 1 : g.res === 'draw' ? 0.5 : 0;
    const acc = L.sum?.[g.color]?.acc;
    let h = new Date(g.end).getHours(); if (h < 5) h += 24;
    const hb = byHour[HOURS.findIndex(([, a, b]) => h >= a && h < b)];
    const sb = bySess[Math.min(3, idx)];
    for (const b of [hb, sb]) { if (!b) continue; b.games++; b.score += sc; if (acc != null) { b.acc += acc; b.accN++; } }
    for (let i = g.color === 'w' ? 0 : 1; i < L.c.length; i += 2) {
      const ch = L.c[i]; if (SKIP.has(ch)) continue;
      const e = ERR.has(ch) ? 1 : 0;
      const mn = Math.floor(i / 2) + 1;
      const mb = byMove[MOVES.findIndex(([a, b]) => mn >= a && mn <= b)];
      mb.moves++; mb.errs += e;
      if (hb) { hb.moves++; hb.errs += e; }
      sb.moves++; sb.errs += e;
      if (g.base > 0 && g.clocks?.length) {
        const left = i >= 2 ? g.clocks[i - 2] : g.base; // وقتك قبل هالنقلة
        if (left != null) { const f = left / g.base; const cb = byClock[CLOCK.findIndex(([, a, b]) => f > a && f <= b)] || byClock[0]; cb.moves++; cb.errs += e; }
      }
    }
  }
  const fin = arr => arr.map(b => ({ ...b, rate: rate(b), s: b.games ? (b.score / b.games) * 100 : null, a: b.accN ? b.acc / b.accN : null }));
  const out = { n, byMove: fin(byMove), byHour: fin(byHour), byClock: fin(byClock), bySess: fin(bySess) };
  out.tips = tips(out);
  return out;
}

// أهم ملاحظة من كل جدول (بس إذا الفرق واضح والعينة كافية)
function tips(W) {
  const t = [];
  const worst = (arr, key, minN) => arr.filter(b => b.moves >= minN && b[key] != null).sort((a, b) => b[key] - a[key])[0];
  const wm = worst(W.byMove, 'rate', 150);
  const all = W.byMove.reduce((s, b) => s + b.errs, 0) / Math.max(1, W.byMove.reduce((s, b) => s + b.moves, 0)) * 100;
  if (wm && wm.rate - all >= 1.5) t.push({ k: 'move', b: wm, text: `أكثر شي تغلط في النقلات ${wm.label}: ${wm.rate.toFixed(1)} غلطة كل ١٠٠ نقلة، ومعدلك في المباراة كلها ${all.toFixed(1)}.` });
  const ws = W.byHour.filter(b => b.games >= 15).sort((a, b) => a.s - b.s)[0];
  const bs = W.byHour.filter(b => b.games >= 15).sort((a, b) => b.s - a.s)[0];
  if (ws && bs && bs.s - ws.s >= 8) t.push({ k: 'hour', b: ws, text: `نتيجتك في ${ws.label} ${Math.round(ws.s)}%، وفي ${bs.label} ${Math.round(bs.s)}%.` });
  const cl = W.byClock.filter(b => b.moves >= 80), calm = cl[0];
  const press = cl.filter(b => b !== calm).sort((a, b) => b.rate - a.rate)[0];
  if (calm && press && press.rate - calm.rate >= 2) t.push({ k: 'clock', b: press, text: `لما يبقى لك ${press.label} من الوقت، أخطاءك ${press.rate.toFixed(1)} كل ١٠٠ نقلة، بدل ${calm.rate.toFixed(1)} لما وقتك مريح.` });
  const ss = W.bySess.filter(b => b.games >= 10);
  if (ss.length >= 2) {
    const first = ss[0], late = ss.slice(1).sort((a, b) => a.s - b.s)[0];
    if (first.s - late.s >= 7) t.push({ k: 'sess', b: late, text: `أول مباراة في الجلسة نتيجتك ${Math.round(first.s)}%، و${late.label} ${Math.round(late.s)}%. التعب أو العصبية يأثرون.` });
  }
  return t;
}
