// يولّد مباريات تجريبية (للعرض فقط) بأسلوب ملفات PGN من chess.com
import { Chess } from '../js/../vendor/chess.js';
import { nodeEngine } from './node-engine.mjs';
import fs from 'fs';
const out = process.argv[2], N = +process.argv[3] || 40;
const ME = 'demo_player';
const opps = ['Knight_Rider88','pawnstorm_21','QueenGambitFan','Bahrain_Rook','endgame_ali','Blitz_Bader','tactix_salem','Hassan_e4','Castle_King7','zug_zwang','m_almansoori','the_sicilian'];
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = a => a[Math.floor(rnd() * a.length)];
const e = nodeEngine();
const games = [];
let rating = { rapid: 1080, blitz: 990, bullet: 900 };
const startDate = Date.UTC(2026, 5, 20);
for (let g = 0; g < N; g++) {
  const r = rnd();
  const [tc, tclass] = r < 0.55 ? ['600', 'rapid'] : r < 0.88 ? ['180+2', 'blitz'] : ['60', 'bullet'];
  const [base, inc] = tc.split('+').map(Number);
  const meWhite = rnd() < 0.5;
  const opp = pick(opps), oppElo = Math.round(rating[tclass] + (rnd() - 0.5) * 160);
  // مستوى "أنا" ضعيف في النهايات وتحت ضغط الوقت (عشان الإحصائيات يكون لها معنى)
  const c = new Chess(); const sans = [], clocks = [];
  let clk = { w: base, b: base }, term = null, result = null;
  const myOpenings = meWhite ? ['e4', 'e4', 'd4'] : null;
  for (let ply = 0; ply < 140 && !c.isGameOver(); ply++) {
    const turn = c.turn(); const mine = (turn === 'w') === meWhite;
    const { np } = (() => { let np = 0; for (const row of c.board()) for (const s of row) if (s && !'pk'.includes(s.type)) np += {n:3,b:3,r:5,q:9}[s.type]; return { np }; })();
    const res = await e.analyze(c.fen(), { depth: 2 + Math.floor(rnd() * 4), multipv: 4 });
    const lines = res.lines;
    let err = mine ? (np <= 14 ? 0.45 : clk[turn] < base * 0.15 ? 0.5 : 0.22) : 0.25;
    let mv, chosen = lines[0];
    if (ply === 0 && myOpenings) mv = pick(['e2e4', 'e2e4', 'd2d4']);
    else if (rnd() < err && lines.length > 1) { chosen = pick(lines.slice(1)); mv = chosen.pv[0]; }
    else mv = lines[0].pv[0];
    const m = c.move({ from: mv.slice(0, 2), to: mv.slice(2, 4), promotion: mv[4] }) || c.move(c.moves()[0]);
    sans.push(m.san);
    const think = Math.min(clk[turn] * (0.03 + rnd() * 0.08), base / 8) + rnd();
    clk[turn] = Math.max(0, clk[turn] - think) + (inc || 0);
    clk[turn] = Math.round(clk[turn] * 10) / 10;
    clocks.push(clk[turn]);
    if (clk[turn] <= 0.1 || (mine && tclass !== 'rapid' && clk[turn] < 3 && rnd() < 0.3)) { clocks[clocks.length - 1] = 0; term = 'time'; result = turn === 'w' ? '0-1' : '1-0'; break; }
    const ev = chosen.cp ?? (chosen.mate > 0 ? 5000 : -5000);
    const whiteEv = turn === 'w' ? ev : -ev;
    if (ply > 30 && Math.abs(whiteEv) > 900 && rnd() < 0.12) { term = 'resign'; result = whiteEv > 0 ? '1-0' : '0-1'; break; }
    if (ply > 80 && Math.abs(whiteEv) < 40 && rnd() < 0.1) { term = 'agree'; result = '1/2-1/2'; break; }
  }
  if (!result) {
    if (c.isCheckmate()) { term = 'mate'; result = c.turn() === 'w' ? '0-1' : '1-0'; }
    else if (c.isGameOver()) { term = c.isThreefoldRepetition() ? 'rep' : c.isStalemate() ? 'stale' : 'insuf'; result = '1/2-1/2'; }
    else { term = 'agree'; result = '1/2-1/2'; }
  }
  const W = meWhite ? ME : opp, B = meWhite ? opp : ME;
  const winner = result === '1-0' ? W : result === '0-1' ? B : null;
  const T = { mate: `${winner} won by checkmate`, resign: `${winner} won by resignation`, time: `${winner} won on time`, agree: 'Game drawn by agreement', rep: 'Game drawn by repetition', stale: 'Game drawn by stalemate', insuf: 'Game drawn by insufficient material' }[term];
  const myElo = rating[tclass];
  const myRes = !winner ? 0.5 : winner === ME ? 1 : 0;
  const exp = 1 / (1 + 10 ** ((oppElo - myElo) / 400));
  rating[tclass] = Math.round(myElo + 32 * (myRes - exp));
  const end = new Date(startDate + g * (180 * 86400000 / N) + rnd() * 86400000 * 0.9);
  const d = `${end.getUTCFullYear()}.${String(end.getUTCMonth()+1).padStart(2,'0')}.${String(end.getUTCDate()).padStart(2,'0')}`;
  const t = `${String(end.getUTCHours()).padStart(2,'0')}:${String(end.getUTCMinutes()).padStart(2,'0')}:00`;
  const fmtc = s => `${Math.floor(s/3600)}:${String(Math.floor(s/60)%60).padStart(2,'0')}:${(s%60).toFixed(1).padStart(4,'0')}`;
  const mt = sans.map((s, i) => `${i % 2 ? `${Math.floor(i/2)+1}...` : `${i/2+1}.`} ${s} {[%clk ${fmtc(clocks[i])}]}`).join(' ');
  games.push(`[Event "Live Chess"]\n[Site "Chess.com"]\n[Date "${d}"]\n[Round "-"]\n[White "${W}"]\n[Black "${B}"]\n[Result "${result}"]\n[WhiteElo "${meWhite ? myElo : oppElo}"]\n[BlackElo "${meWhite ? oppElo : myElo}"]\n[TimeControl "${tc}"]\n[Termination "${T}"]\n[EndDate "${d}"]\n[EndTime "${t}"]\n[Link "https://www.chess.com/game/live/demo${1000+g}"]\n\n${mt} ${result}\n`);
  process.stdout.write('.');
}
fs.writeFileSync(out, games.join('\n'));
console.log('\nwritten', games.length);
e.terminate(); process.exit(0);
