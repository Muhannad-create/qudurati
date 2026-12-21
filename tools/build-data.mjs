// يجهّز بيانات جاهزة للموقع: مباريات موحّدة + مراجعة خفيفة لكل مباراة محللة (عشان الموقع يفتح بسرعة)
// الاستعمال: node tools/build-data.mjs <games.json|games.pgn> <username> <base>
// يكتب data/<base>-games.json ويضيف "lite" لـ data/<base>-analysis.json
import fs from 'fs';
import { importPgnText, setBook } from '../js/data.js';
import { classifyGame, toLite } from '../js/review.js';
const [, , src, user, base] = process.argv;
const book = JSON.parse(fs.readFileSync(new URL('../data/book.json', import.meta.url))); setBook(book);
const raw = fs.readFileSync(src, 'utf8');
const games = importPgnText(src.endsWith('.json') ? JSON.parse(raw).filter(x => typeof x === 'string').join('\n\n') : raw, user).sort((a, b) => b.end - a.end);
const anFile = new URL(`../data/${base}-analysis.json`, import.meta.url);
const an = fs.existsSync(anFile) ? JSON.parse(fs.readFileSync(anFile)) : {};
const unpack = ev => ev.map(lines => ({ lines: lines.map(([cp, mate, mw, pv]) => ({ cp: cp ?? undefined, mate: mate ?? undefined, mateWinner: mw ?? undefined, pv: pv ? pv.split(' ') : [] })) }));
let n = 0;
for (const g of games) if (an[g.id]) { an[g.id].lite = toLite(classifyGame(g.sans, unpack(an[g.id].evals), book)); n++; }
fs.writeFileSync(new URL(`../data/${base}-games.json`, import.meta.url), JSON.stringify(games));
fs.writeFileSync(anFile, JSON.stringify(an));
console.log(games.length, 'games,', n, 'reviewed');
