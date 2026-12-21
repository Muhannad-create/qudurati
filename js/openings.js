// دروس الافتتاح: المواقف اللي تتكرر عليك في أول ١٢ نقلة، وش تلعب فيها، ووش الأفضل
import { Chess } from '../vendor/chess.js';
import { fenKey, pvToSan } from './review.js';

const MAX_PLY = 24;

// games: مباريات (نفس النوع)، getAn(id) → { evals, lite } أو null
export function openingLessons(games, getAn, { minCount = 3, minLoss = 5 } = {}) {
  const pos = new Map();
  for (const g of games) {
    const a = getAn(g.id);
    if (!a?.lite) continue;
    const c = new Chess();
    const line = [];
    const score = g.res === 'win' ? 1 : g.res === 'draw' ? 0.5 : 0;
    for (let i = 0; i < Math.min(MAX_PLY, g.sans.length); i++) {
      const before = c.fen();
      const mv = c.move(g.sans[i]);
      if (!mv) break;
      const mine = (i % 2 === 0) === (g.color === 'w');
      if (mine) {
        const k = fenKey(before);
        let p = pos.get(k);
        if (!p) {
          const best = a.evals[i]?.[0];
          pos.set(k, (p = { fen: before, ply: i, color: g.color, line: line.slice(), n: 0, moves: {}, bestUci: best?.[3]?.split(' ')[0] || null, bestEp: a.lite.eb[i] }));
        }
        p.n++;
        const m = (p.moves[mv.san] ||= { san: mv.san, uci: mv.from + mv.to + (mv.promotion || ''), n: 0, score: 0, loss: 0, cls: {} });
        m.n++; m.score += score;
        m.loss += Math.max(0, (a.lite.eb[i] ?? 0) - (a.lite.ep[i] ?? 0));
        const ch = a.lite.c[i]; m.cls[ch] = (m.cls[ch] || 0) + 1;
      }
      line.push(mv.san);
    }
  }
  const out = [];
  for (const p of pos.values()) {
    if (p.n < minCount) continue;
    const moves = Object.values(p.moves).sort((x, y) => y.n - x.n);
    const top = moves[0];
    const avgLoss = top.loss / top.n;
    if (!p.bestUci || top.uci === p.bestUci || avgLoss < minLoss) continue;
    const bestSan = pvToSan(p.fen, [p.bestUci], 1)[0];
    const bestPlayed = moves.find(m => m.uci === p.bestUci);
    out.push({
      ...p, moves, top, avgLoss, bestSan, bestPlayed,
      weight: p.n * avgLoss,
      lineText: p.line.map((s, i) => (i % 2 === 0 ? `${i / 2 + 1}.${s}` : s)).join(' '),
    });
  }
  return out.sort((a, b) => b.weight - a.weight);
}

// شجرة ريبيرتوارك: أول نقلة بالأبيض، وردّك بالأسود على أول نقلة للخصم
export function repertoire(games) {
  const add = (o, k, g) => { const x = (o[k] ||= { k, n: 0, s: 0 }); x.n++; x.s += g.res === 'win' ? 1 : g.res === 'draw' ? 0.5 : 0; };
  const w = {}, b = {};
  for (const g of games) {
    if (!g.sans.length) continue;
    if (g.color === 'w') add(w, '1.' + g.sans[0], g);
    else if (g.sans.length > 1) add(b, `1.${g.sans[0]} ${g.sans[1]}`, g);
  }
  const fin = o => Object.values(o).map(x => ({ ...x, s: (x.s / x.n) * 100 })).sort((a, c) => c.n - a.n);
  return { w: fin(w), b: fin(b) };
}
