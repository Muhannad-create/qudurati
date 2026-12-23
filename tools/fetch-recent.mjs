// يجيب آخر مبارياتك من chess.com ويكتبها في data/recent.json
// يشتغل في GitHub Actions كل كم دقيقة، عشان الموقع يلقى المباريات حتى لو متصفحك ما قدر يوصل chess.com
import fs from 'fs';
const man = JSON.parse(fs.readFileSync(new URL('../data/manifest.json', import.meta.url)));
const u = man.user.toLowerCase();
const API = 'https://api.chess.com/pub/player/';
const H = { accept: 'application/json', 'user-agent': 'qudurati-sync (personal stats site)' };
const get = async url => { const r = await fetch(url, { headers: H }); if (!r.ok) throw new Error(url + ' → HTTP ' + r.status); return r.json(); };
const { archives } = await get(API + u + '/games/archives');
const now = new Date(), cur = `${API}${u}/games/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
const urls = archives.slice(-2); if (!urls.includes(cur)) urls.push(cur);
const games = [];
for (const url of urls) {
  try { const j = await get(url); games.push(...j.games); } catch (e) { if (url !== cur) throw e; }
}
const keep = ['url', 'pgn', 'end_time', 'time_control', 'time_class', 'rated', 'accuracies', 'rules', 'white', 'black'];
// آخر ٣٠ يوم بس (الأقدم محفوظ في متصفحك وفي ملفات الموقع)
const cutoff = Date.now() / 1000 - 30 * 86400;
const slim = games.filter(g => g.end_time >= cutoff).sort((a, b) => b.end_time - a.end_time).map(g => Object.fromEntries(keep.filter(k => g[k] !== undefined).map(k => [k, g[k]])));
let stats = null;
try { const st = await get(API + u + '/stats'); stats = {}; for (const k of ['bullet', 'blitz', 'rapid', 'daily']) { const x = st['chess_' + k]?.last?.rating; if (x) stats[k] = x; } } catch {}
const out = new URL('../data/recent.json', import.meta.url);
const old = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out)) : null;
const sig = o => JSON.stringify([o?.games?.map(g => g.url), o?.stats]);
const next = { user: u, t: Date.now(), stats, games: slim };
if (old && sig(old) === sig(next)) { console.log('no change', slim.length); process.exit(0); }
fs.writeFileSync(out, JSON.stringify(next));
console.log('updated', slim.length, 'games');
