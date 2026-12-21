// تحليل مباريات كاملة بـ Stockfish في Node، وحفظ التقييمات في ملف JSON يقرأه الموقع
// الاستعمال: node tools/analyze.mjs <games.pgn> <username> <out.json> [depth]
import fs from 'fs';
import { nodeEngine } from './node-engine.mjs';
import { analyzeGame } from '../js/engine.js';
import { importPgnText, setBook } from '../js/data.js';
const [, , pgnFile, user, out, depthArg] = process.argv;
setBook(JSON.parse(fs.readFileSync(new URL('../data/book.json', import.meta.url))));
const games = importPgnText(fs.readFileSync(pgnFile, 'utf8'), user);
const prev = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : {};
const depth = +depthArg || 14;
const e = nodeEngine();
let done = 0;
for (const g of games) {
  if (prev[g.id]?.depth >= depth) { done++; continue; }
  const evals = await analyzeGame(e, g.sans, { depth });
  // نخزن بشكل مختصر: [cp|null, mate|null, mateWinner, pv] لكل سطر
  prev[g.id] = { depth, evals: evals.map(x => x.lines.map(l => [l.cp ?? null, l.mate ?? null, l.mateWinner ?? null, l.pv.slice(0, 6).join(' ')])) };
  done++;
  if (done % 5 === 0) fs.writeFileSync(out, JSON.stringify(prev));
  process.stdout.write(`\r${done}/${games.length}`);
}
fs.writeFileSync(out, JSON.stringify(prev));
console.log('\nsaved', Object.keys(prev).length, 'games →', out);
e.terminate(); process.exit(0);
