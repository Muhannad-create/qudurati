// تحليل مباريات كاملة بـ Stockfish في Node، وحفظ التقييمات في ملف JSON يقرأه الموقع
// الاستعمال: node tools/analyze.mjs <games.pgn> <username> <out.json> [depth]
import fs from 'fs';
import { nodeEngine } from './node-engine.mjs';
import { analyzeGame } from '../js/engine.js';
import { importPgnText, setBook } from '../js/data.js';
const [, , pgnFile, user, out, depthArg, limitArg, shardArg] = process.argv;
setBook(JSON.parse(fs.readFileSync(new URL('../data/book.json', import.meta.url))));
const raw = fs.readFileSync(pgnFile, 'utf8');
// يقبل ملف PGN أو JSON (مصفوفة نصوص PGN). limit: أحدث N مباراة، shard: "i/k" لتقسيم الشغل على أكثر من عملية
let games = importPgnText(pgnFile.endsWith('.json') ? JSON.parse(raw).join('\n\n') : raw, user).sort((a, b) => b.end - a.end);
if (process.env.TCLASS) games = games.filter(g => g.tclass === process.env.TCLASS); // مثلاً TCLASS=rapid
if (+limitArg) games = games.slice(0, +limitArg);
if (shardArg) { const [i, k] = shardArg.split('/').map(Number); games = games.filter((_, j) => j % k === i); }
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
