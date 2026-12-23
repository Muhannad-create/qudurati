// جلب المباريات من chess.com أو من ملفات PGN، وتوحيد شكلها
import { Chess } from '../vendor/chess.js';
import { fenKey } from './review.js';

const API = 'https://api.chess.com/pub/player/';

let BOOK = null;
export async function loadBook() {
  if (BOOK) return BOOK;
  try { BOOK = await (await fetch('data/book.json')).json(); } catch { BOOK = {}; }
  return BOOK;
}
export const getBook = () => BOOK;
export const setBook = b => { BOOK = b; };

// تقسيم ملف PGN فيه أكثر من مباراة
export function splitPgn(text) {
  return text.replace(/\r/g, '').split(/\n\s*\n(?=\[Event )/).map(s => s.trim()).filter(s => s.startsWith('['));
}

function parseHeaders(pgn) {
  const h = {};
  for (const m of pgn.matchAll(/^\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm)) h[m[1]] = m[2];
  return h;
}

// استخراج النقلات والساعة من نص النقلات
function parseMoves(pgn) {
  const body = pgn.replace(/^\[.*\]\s*$/gm, '');
  const sans = [], clocks = [];
  const re = /\{([^}]*)\}|\(|\)|(\d+\.(?:\.\.)?)|(\$\d+)|(1-0|0-1|1\/2-1\/2|\*)|([^\s{}()]+)/g;
  let depth = 0, m;
  while ((m = re.exec(body))) {
    if (m[0] === '(') { depth++; continue; }
    if (m[0] === ')') { depth--; continue; }
    if (depth) continue;
    if (m[1] != null) {
      const ck = m[1].match(/%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (ck && sans.length) clocks[sans.length - 1] = +ck[1] * 3600 + +ck[2] * 60 + +ck[3];
      continue;
    }
    if (m[5]) sans.push(m[5].replace(/[!?]+$/, ''));
  }
  return { sans, clocks };
}

export function timeClassOf(tc) {
  if (!tc || tc === '-') return 'rapid';
  if (tc.includes('/')) return 'daily';
  const [b, i] = tc.split('+').map(Number);
  const est = (b || 0) + 40 * (i || 0);
  return est < 180 ? 'bullet' : est < 600 ? 'blitz' : 'rapid';
}

function termFromHeader(t = '', result) {
  t = t.toLowerCase();
  if (t.includes('checkmate')) return 'checkmated';
  if (t.includes('resignation')) return 'resigned';
  if (t.includes('timeout vs') || t.includes('insufficient material') && t.includes('time')) return 'timevsinsufficient';
  if (t.includes('on time') || t.includes('timeout')) return 'timeout';
  if (t.includes('abandon')) return 'abandoned';
  if (t.includes('repetition')) return 'repetition';
  if (t.includes('agreement')) return 'agreed';
  if (t.includes('stalemate')) return 'stalemate';
  if (t.includes('insufficient')) return 'insufficient';
  if (t.includes('50')) return '50move';
  return result === '1/2-1/2' ? 'agreed' : 'resigned';
}

function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return 'g' + (h >>> 0).toString(36); }

// openingOf: أعمق موقف معروف وصلت له المباراة
export function openingOf(sans, book) {
  if (!book) return null;
  const c = new Chess(); let found = null;
  for (let i = 0; i < Math.min(sans.length, 30); i++) {
    if (!c.move(sans[i])) break;
    const k = fenKey(c.fen());
    if (!(k in book)) break;
    if (book[k]) found = book[k];
  }
  return found;
}

// توحيد مباراة من PGN (+ بيانات chess.com إذا موجودة)
export function normalize(pgn, me, extra = {}) {
  const h = parseHeaders(pgn);
  if (h.Variant && h.Variant !== 'Standard') return null;
  if (h.SetUp === '1' && h.FEN) return null; // نتجاهل البدايات الخاصة (Chess960 وغيرها)
  const { sans, clocks } = parseMoves(pgn);
  if (!sans.length) return null;
  // تأكد من صحة النقلات
  const c = new Chess(); let ok = 0;
  for (const s of sans) { try { if (!c.move(s)) break; } catch { break; } ok++; }
  sans.length = ok; clocks.length = Math.min(clocks.length, ok);
  const white = h.White || '?', black = h.Black || '?';
  const meL = (me || '').toLowerCase();
  let color = white.toLowerCase() === meL ? 'w' : black.toLowerCase() === meL ? 'b' : null;
  if (!color) return null;
  const result = h.Result || '*';
  const me_ = result === '1/2-1/2' ? 'draw' : result === '1-0' ? (color === 'w' ? 'win' : 'loss') : result === '0-1' ? (color === 'b' ? 'win' : 'loss') : 'draw';
  const date = (h.EndDate || h.UTCDate || h.Date || '').replace(/\./g, '-');
  const time = h.EndTime || h.UTCTime || '00:00:00';
  let end = extra.end_time ? extra.end_time * 1000 : Date.parse(`${date}T${time.replace(/ .*/, '')}Z`) || 0;
  const tc = extra.time_control || h.TimeControl || '';
  const [base, inc] = tc.includes('/') ? [0, 0] : tc.split('+').map(Number);
  const book = getBook();
  const op = openingOf(sans, book);
  let opening = op ? op[1] : null, eco = op ? op[0] : h.ECO || '';
  if (!opening && h.ECOUrl) opening = decodeURIComponent(h.ECOUrl.split('/').pop()).replace(/-/g, ' ');
  const url = extra.url || h.Link || '';
  return {
    id: (h.Link || url) ? (h.Link || url).split('/').filter(Boolean).pop() : hash(white + black + date + time + sans.join('')),
    url, end, tc, base: base || 0, inc: inc || 0,
    tclass: extra.time_class || timeClassOf(tc), rated: extra.rated ?? true,
    white, black, wElo: +h.WhiteElo || null, bElo: +h.BlackElo || null,
    result, color, res: me_, term: extra.term || termFromHeader(h.Termination, result),
    myElo: color === 'w' ? +h.WhiteElo || null : +h.BlackElo || null,
    oppElo: color === 'w' ? +h.BlackElo || null : +h.WhiteElo || null,
    opp: color === 'w' ? black : white,
    eco, opening: opening || 'Unknown Opening', sans, clocks,
    acc: extra.accuracies ? extra.accuracies[color === 'w' ? 'white' : 'black'] : null,
  };
}

function fromApiGame(g, me) {
  if (g.rules && g.rules !== 'chess') return null;
  if (!g.pgn) return null;
  const meL = me.toLowerCase();
  const side = g.white?.username?.toLowerCase() === meL ? g.white : g.black;
  const other = side === g.white ? g.black : g.white;
  const code = side.result === 'win' ? other.result : side.result;
  return normalize(g.pgn, me, { url: g.url, end_time: g.end_time, time_control: g.time_control, time_class: g.time_class, rated: g.rated, accuracies: g.accuracies, term: code });
}

// fresh: نتخطى كاش المتصفح (وكاش chess.com إذا bust) عشان المباراة اللي توها خلصت تطلع
// سجل آخر طلبات التحديث (يطلع في التضبيطات عشان نعرف وين المشكلة)
export const SYNC_LOG = [];
const logReq = (url, what) => { SYNC_LOG.push({ t: Date.now(), url: url.replace(API, ''), what }); if (SYNC_LOG.length > 40) SYNC_LOG.shift(); };
async function getJSON(url, fresh, bust) {
  const u = bust ? url + (url.includes('?') ? '&' : '?') + '_=' + Date.now() : url;
  let r;
  try { r = await fetch(u, { headers: { accept: 'application/json' }, cache: fresh ? 'no-cache' : 'default' }); }
  catch (e) {
    logReq(u, 'ما وصل: ' + e.message);
    if (bust) return getJSON(url, fresh, false); // يمكن chess.com ما يحب الرابط المعدل: نرجع للعادي
    throw e;
  }
  if (!r.ok) {
    logReq(u, 'HTTP ' + r.status);
    if (bust && r.status !== 404) return getJSON(url, fresh, false);
    const e = new Error('HTTP ' + r.status); e.status = r.status; throw e;
  }
  const j = await r.json();
  logReq(u, 'تمام' + (j.games ? ` · ${j.games.length} مباراة، آخرها ${j.games.length ? new Date(Math.max(...j.games.map(g => g.end_time || 0)) * 1000).toLocaleString('en-GB') : '—'}` : j.archives ? ` · ${j.archives.length} شهر، آخرها ${j.archives.at(-1)?.split('/games/')[1]}` : ''));
  return j;
}

// هل نقدر نتصل بـ chess.com مباشرة من هذي الصفحة؟
export async function canReachApi(user) {
  try { await getJSON(API + encodeURIComponent((user || 'hikaru').toLowerCase())); return true; } catch (e) { return !!e.status; }
}

export async function fetchProfile(user) {
  const u = user.toLowerCase();
  const [profile, stats] = await Promise.all([getJSON(API + u), getJSON(API + u + '/stats').catch(() => null)]);
  return { profile, stats };
}

// جلب كل الأرشيف. cache: الأشهر المحفوظة (ما تتغير إلا الشهر الحالي)
export async function fetchAllGames(user, cache, onProgress) {
  const u = user.toLowerCase();
  const { archives } = await getJSON(API + u + '/games/archives');
  const now = new Date();
  const cur = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const out = {};
  for (let i = 0; i < archives.length; i++) {
    const url = archives[i];
    const month = url.split('/games/')[1];
    onProgress?.(i, archives.length, month);
    if (cache[month] && month !== cur && !(i >= archives.length - 2 && cache[month].partial)) { out[month] = cache[month]; continue; }
    const { games } = await getJSON(url);
    out[month] = { games: games.map(g => fromApiGame(g, user)).filter(Boolean), partial: month === cur };
  }
  onProgress?.(archives.length, archives.length, '');
  return out;
}

// آخر شهرين بس (للتحديث السريع بعد ما تلعب)
export async function fetchRecent(user, bust) {
  const u = user.toLowerCase();
  const [{ archives }, st] = await Promise.all([getJSON(API + u + '/games/archives', true, bust), getJSON(API + u + '/stats', true, bust).catch(() => null)]);
  // الشهر الحالي حسب وقت chess.com (UTC): نضيفه حتى لو الأرشيف ما حدّث قائمته للحين
  const now = new Date(), curUrl = `${API}${u}/games/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const urls = archives.slice(-2); if (!urls.includes(curUrl)) urls.push(curUrl);
  const games = [];
  for (const url of urls) { try { const { games: gs } = await getJSON(url, true, bust); games.push(...gs.map(g => fromApiGame(g, user)).filter(Boolean)); } catch (e) { if (url !== curUrl) throw e; } }
  let stats = null;
  if (st) { stats = {}; for (const k of ['bullet', 'blitz', 'rapid', 'daily']) { const x = st['chess_' + k]?.last?.rating; if (x) stats[k] = x; } }
  return { games, stats };
}

// نسخة من مبارياتك يجيبها GitHub كل ١٠ دقايق (data/recent.json): تشتغل حتى لو متصفحك ما وصل chess.com
export async function fetchMirror(user) {
  const url = 'data/recent.json?t=' + Date.now();
  let r;
  try { r = await fetch(url, { cache: 'no-store' }); } catch (e) { logReq('GitHub: recent.json', 'ما وصل: ' + e.message); throw e; }
  if (!r.ok) { logReq('GitHub: recent.json', 'HTTP ' + r.status); const e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
  const j = await r.json();
  if (j.user?.toLowerCase() !== user.toLowerCase()) return { games: [], stats: null, t: 0 };
  logReq('GitHub: recent.json', `تمام · ${j.games.length} مباراة، آخرها ${j.games.length ? new Date(Math.max(...j.games.map(g => g.end_time || 0)) * 1000).toLocaleString('en-GB') : '—'} · نسخة ${new Date(j.t).toLocaleTimeString('en-GB')}`);
  return { games: j.games.map(g => fromApiGame(g, user)).filter(Boolean), stats: j.stats, t: j.t };
}

export function importPgnText(text, me) {
  return splitPgn(text).map(p => normalize(p, me)).filter(Boolean);
}

// أكثر اسم يتكرر في الملفات (عشان نعرف أنت مين)
export function guessUser(text) {
  const n = {};
  for (const m of text.matchAll(/^\[(White|Black)\s+"([^"]+)"\]/gm)) n[m[2]] = (n[m[2]] || 0) + 1;
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

export const monthPgnUrl = (user, y, m) => `${API}${encodeURIComponent(user.toLowerCase())}/games/${y}/${String(m).padStart(2, '0')}/pgn`;
