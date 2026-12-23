// قدراتي — الملف الرئيسي: البيانات، التنقل، والصفحات
import { Chess } from '../vendor/chess.js';
import { $, $$, esc, fmt, fmt1, fmtDate, fmtClock, ls, idb, toast, pct, logAct, dayKey } from './util.js';
import { Board, THEMES, applyTheme, classIcon } from './board.js';
import { play, moveSound, soundPrefs, SOUND_KINDS, setCustomSound, hasCustom } from './sound.js';
import { Engine, analyzeGame } from './engine.js';
import { CLASSES, CLASS_ORDER, classifyGame, explain, pvToSan, evalText, winPct, moverPct, fenKey, toLite, fromLite } from './review.js';
import { loadBook, getBook, importPgnText, guessUser, canReachApi, fetchProfile, fetchAllGames, fetchRecent, fetchMirror, monthPgnUrl, SYNC_LOG } from './data.js';
import { computeInsights, buildPlan, TCLASS, TERM, AREA } from './insights.js';
import { openingLessons, repertoire } from './openings.js';
import { explainMistake, punish } from './explain.js';
import { initOpenings, openingsView, dueCount } from './repertoire.js';
import { computeWhen } from './when.js';
import { initLearn, learnView } from './learn.js';
const APP_VER = '2026-12-23b';
import { initTrain, botView, puzzlesView, navButtons, bindNavKeys } from './train.js';

const DEFAULT_PREFS = { ui: 'dark', theme: 'green', coords: true, legal: true, anim: 200, sound: true, vol: 0.7, icons: true, arrows: true, evalbar: true, depth: 14, autoflip: true, lines: 2, premove: true };
const S = {
  prefs: { ...DEFAULT_PREFS, ...ls.get('prefs', {}) },
  user: ls.get('user', ''), games: [], analyses: {}, reviews: {}, demo: false, stats: null, profile: null,
  current: ls.get('current', null), insights: null, queue: [], running: false, stopJob: false,
};
const byId = id => S.games.find(g => g.id === id);
let cleanup = []; // أشياء نوقفها لما نطلع من الصفحة

// ———————————————————— البيانات ————————————————————
const pack = evals => evals.map(x => x.lines.map(l => [l.cp ?? null, l.mate ?? null, l.mateWinner ?? null, (l.pv || []).slice(0, 6).join(' ')]));
const unpack = ev => ev.map(lines => ({ lines: lines.map(([cp, mate, mw, pv]) => ({ cp: cp ?? undefined, mate: mate ?? undefined, mateWinner: mw ?? undefined, pv: pv ? pv.split(' ') : [] })) }));

function review(id) {
  if (S.reviews[id]) return S.reviews[id];
  const g = byId(id), a = S.analyses[id];
  if (!g || !a) return null;
  return (S.reviews[id] = classifyGame(g.sans, unpack(a.evals), getBook()));
}
// المراجعة الخفيفة: محفوظة مع التحليل، وإذا ما كانت موجودة نحسبها مرة وحدة
const liteCache = {};
function lite(id) {
  if (liteCache[id]) return liteCache[id];
  const a = S.analyses[id]; if (!a) return null;
  if (!a.lite) { const r = review(id); if (!r) return null; a.lite = toLite(r); }
  return (liteCache[id] = fromLite(a.lite));
}
// نوع الوقت اللي نقرأ منه القوة والضعف (الرابيد افتراضياً: أخطاء البوليت سببها الوقت مو المستوى)
const curTc = () => { const t = ls.get('tcf', null); if (t && (t === 'all' || S.games.some(g => g.tclass === t))) return t; return S.games.some(g => g.tclass === 'rapid') ? 'rapid' : 'all'; };
function insights(tc = curTc()) {
  S.insights ||= {};
  if (S.insights[tc]) return S.insights[tc];
  const gs = tc === 'all' ? S.games : S.games.filter(g => g.tclass === tc);
  const rv = {};
  for (const g of gs) { const r = lite(g.id); if (r) rv[g.id] = r; }
  return (S.insights[tc] = computeInsights(gs, rv));
}
const dirty = () => { S.insights = null; };
const tcLabel = tc => (tc === 'all' ? 'كل الأنواع' : TCLASS[tc]);
function tcChips(onPick) {
  const cur = curTc(), opts = ['rapid', 'blitz', 'bullet', 'all'].filter(t => t === 'all' || S.games.some(g => g.tclass === t));
  return `<div class="filters" id="tcf">${opts.map(t => `<button type="button" class="chip" data-t="${t}" aria-pressed="${t === cur}">${tcLabel(t)}</button>`).join('')}</div>`;
}
function bindTcChips(v) { $$('#tcf .chip', v).forEach(c => (c.onclick = () => { ls.set('tcf', c.dataset.t); route(); })); }

async function loadBundled(base, user) {
  try {
    const [pgn, an] = await Promise.all([
      // ملفات .pgn ما تنخدم في كل مكان، فنحفظ المباريات كـ JSON: مصفوفة نصوص PGN
      fetch(`data/${base}-games.json`).then(r => (r.ok ? r.json() : [])).catch(() => []),
      fetch(`data/${base}-analysis.json`).then(r => (r.ok ? r.json() : {})).catch(() => ({})),
    ]);
    // الملف إما نصوص PGN، أو مباريات جاهزة (أسرع بكثير في الفتح)
    const games = pgn.filter(x => typeof x === 'object' && x && x.id && Array.isArray(x.sans));
    const texts = pgn.filter(x => typeof x === 'string');
    if (texts.length) games.push(...importPgnText(texts.join('\n\n'), user));
    return { games, analyses: an };
  } catch { return { games: [], analyses: {} }; }
}

function mergeGames(list) {
  const m = new Map(S.games.map(g => [g.id, g]));
  for (const g of list) m.set(g.id, g);
  S.games = [...m.values()].sort((a, b) => b.end - a.end);
  dirty();
}
async function saveGames() { if (!S.demo && S.user) await idb.set('games:' + S.user.toLowerCase(), S.games); }

async function boot() {
  applyTheme(S.prefs.theme); soundPrefs(S.prefs);
  for (const k of Object.keys(SOUND_KINDS)) idb.get('snd:' + k).then(b => b && setCustomSound(k, b).catch(() => {})); document.documentElement.dataset.theme = S.prefs.ui;
  await loadBook();
  // ملف بيانات جاهز (أجهّزه لك أنا من حسابك) إذا موجود
  let manifest = null;
  try { const r = await fetch('data/manifest.json'); if (r.ok) manifest = await r.json(); } catch {}
  if (!S.user && manifest?.user) { S.user = manifest.user; ls.set('user', S.user); }
  if (S.user) {
    S.games = (await idb.get('games:' + S.user.toLowerCase())) || [];
    for (const a of await idb.prefix('an:')) S.analyses[a.id] = a;
    S.stats = await idb.get('stats:' + S.user.toLowerCase());
    if (manifest?.user?.toLowerCase() === S.user.toLowerCase()) {
      const b = await loadBundled(manifest.base, S.user);
      mergeGames(b.games);
      for (const [id, a] of Object.entries(b.analyses)) if (!S.analyses[id] || S.analyses[id].depth < a.depth) S.analyses[id] = { id, ...a };
    }
    S.games.sort((a, b) => b.end - a.end);
  }
  // الخطة الشخصية (أكتبها أنا من تحليل مبارياتك)
  try { const r = await fetch('data/plan.json'); if (r.ok) { const pl = await r.json(); if (S.user && pl.user?.toLowerCase() === S.user.toLowerCase()) S.myPlan = pl; } } catch {}
  if (!S.games.length) {
    S.demo = true;
    const b = await loadBundled('demo', 'demo_player');
    S.games = b.games.sort((a, b) => b.end - a.end);
    for (const [id, a] of Object.entries(b.analyses)) S.analyses[id] = { id, ...a };
  }
  updateChrome();
  $('#syncBtn').onclick = () => syncNow(false);
  addEventListener('hashchange', route);
  route();
  // مزامنة تلقائية مع chess.com: أول ما تفتح الموقع، وكل 3 دقايق والصفحة مفتوحة
  if (!S.demo && S.user) {
    syncNow(true);
    setInterval(() => { if (document.visibilityState === 'visible') syncNow(true); }, 180000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - (S.lastSync || 0) > 60000) syncNow(true); });
  }
}

// يجيب آخر مبارياتك من chess.com ويحللها على طول
async function syncNow(quiet) {
  if (S.syncing || S.demo || !S.user) return;
  const btn = $('#syncBtn'), lab = $('#syncTxt');
  S.syncing = true; btn.hidden = false; btn.classList.add('spin'); lab.textContent = 'أحدّث…';
  try {
    // مصدرين: chess.com مباشرة من متصفحك، ونسخة GitHub (تتحدث كل ١٠ دقايق). نستعمل اللي يرد
    if (!S.apiOk) S.apiOk = await canReachApi(S.user);
    const [direct, mirror] = await Promise.all([
      S.apiOk ? fetchRecent(S.user, !quiet).catch(() => null) : null,
      fetchMirror(S.user).catch(() => null),
    ]);
    if (!direct && !mirror) {
      const claude = /claude\.ai|claudeusercontent/.test(location.hostname) || location.hostname.includes('artifact');
      lab.textContent = claude ? 'التحديث التلقائي في رابط GitHub بس' : 'chess.com ما رد، بحاول بعدين';
      btn.title = claude ? 'افتح muhannad-create.github.io/qudurati عشان التحديث التلقائي' : 'اضغط عشان تحاول مرة ثانية';
      if (!quiet) toast('ما قدرت أوصل chess.com. جرّب بعد شوي.');
      return;
    }
    const have = new Set(S.games.map(g => g.id));
    const games = [...(direct?.games || []), ...(mirror?.games || [])];
    const stats = direct?.stats || mirror?.stats;
    if (stats) { S.stats = stats; idb.set('stats:' + S.user.toLowerCase(), stats); }
    const fm = new Map(); for (const g of games) if (!have.has(g.id)) fm.set(g.id, g);
    const fresh = [...fm.values()];
    S.lastSync = Date.now();
    if (fresh.length) {
      mergeGames(fresh); await saveGames();
      fresh.sort((a, b) => b.end - a.end);
      enqueue(fresh.slice(0, 15).map(g => g.id), true);
      const g = fresh[0];
      toast(`جبت ${fresh.length} مباراة جديدة. آخر وحدة ضد ${g.opp} (${{ win: 'فوز', loss: 'خسارة', draw: 'تعادل' }[g.res]}). جاري تحليلها…`, 5000);
      // ما نعيد رسم الصفحة بروحنا (يقطع عليك اللي تسويه). نطلع زر صغير بس
      freshPill(`${fresh.length} ${fresh.length === 1 ? 'مباراة جديدة' : 'مباريات جديدة'} · اعرض`);
    } else if (!quiet) {
      const lastEnd = Math.max(0, ...games.map(g => g.end || 0));
      const ago = lastEnd ? Math.round((Date.now() - lastEnd) / 60000) : null;
      const agoTxt = ago == null ? '' : ago < 60 ? `قبل ${ago} دقيقة` : ago < 1440 ? `قبل ${Math.round(ago / 60)} ساعة` : fmtDate(lastEnd);
      toast(`ما في مباريات جديدة. آخر مباراة وصلتني من chess.com كانت ${agoTxt}. إذا توك خلصت وحدة، chess.com أحياناً يتأخر دقايق، وبحدّث بروحي كل ٣ دقايق.`, 7000);
    }
    lab.textContent = 'محدّث ' + new Date().toLocaleTimeString('ar', { hour: 'numeric', minute: '2-digit' });
  } catch (e) {
    lab.textContent = 'تعذّر التحديث';
    if (!quiet) toast('ما قدرت أوصل chess.com. جرّب بعد شوي.');
  } finally { S.syncing = false; btn.classList.remove('spin'); }
}

function updateChrome() {
  $('#demoNote').hidden = !S.demo;
  $('#meChip').textContent = S.demo ? 'ربط الحساب' : S.user;
}

// ———————————————————— المحرك والتحليل بالخلفية ————————————————————
let batchEng = null, liveEng = null;
const getBatch = () => (batchEng ||= Engine.browser());
const getLive = () => (liveEng ||= Engine.browser());

function enqueue(ids, front) {
  ids = ids.filter(id => !S.analyses[id] && !S.queue.includes(id));
  S.queue = front ? [...ids, ...S.queue] : [...S.queue, ...ids];
  runQueue();
}
// زر صغير فوق: «فيه جديد، اضغط عشان تشوفه» بدل ما الصفحة تتحدث بروحها
function freshPill(text) {
  let p = $('#freshPill');
  if (!p) { p = document.createElement('button'); p.type = 'button'; p.id = 'freshPill'; p.className = 'freshpill'; document.body.append(p); }
  p.textContent = text; p.hidden = false;
  p.onclick = () => { p.hidden = true; route(); };
}
// التحليل في الخلفية يوقف وأنت تلعب ضد البوت (عشان البوت ما يثقل)
const busyPlaying = () => /^#bot/.test(location.hash) && !!document.querySelector('#bside #resign');
async function runQueue() {
  if (S.running) return;
  S.running = true; S.stopJob = false;
  const total = S.queue.length; let done = 0;
  const bar = $('#jobbar');
  bar.hidden = false;
  while (S.queue.length && !S.stopJob) {
    while (busyPlaying() && !S.stopJob) { $('#jobtxt').textContent = 'التحليل موقف لين تخلص لعبك ضد البوت'; await new Promise(r => setTimeout(r, 2000)); }
    const id = S.queue.shift(), g = byId(id);
    if (!g || S.analyses[id]) continue;
    const label = `تحليل ${done + 1} من ${done + 1 + S.queue.length}: ضد ${g.opp}`;
    const evals = await analyzeGame(getBatch(), g.sans, {
      depth: S.prefs.depth, shouldStop: () => S.stopJob,
      onProgress: (i, n) => { $('#jobtxt').textContent = label; $('#jobfill').style.width = ((done + i / n) / (done + 1 + S.queue.length)) * 100 + '%'; },
    });
    if (!evals) break;
    const a = { id, depth: S.prefs.depth, evals: pack(evals) };
    S.analyses[id] = a; delete S.reviews[id]; delete liteCache[id]; dirty();
    const rr = review(id); if (rr) a.lite = toLite(rr);
    if (!S.demo) idb.set('an:' + id, a);
    done++;
    document.dispatchEvent(new CustomEvent('analyzed', { detail: id }));
  }
  S.running = false; bar.hidden = true;
  if (done) toast(`خلص تحليل ${done} مباراة`);
}
$('#jobstop').onclick = () => { S.stopJob = true; S.queue = []; batchEng?.stop(); };

// ———————————————————— التنقل ————————————————————
const VIEWS = { home, games, review: reviewView, insights: insightsView, plan, bot: botView, puzzles: puzzlesView, openings: openingsView, learn: learnView, analysis, prefs, account };
function route() {
  if ($('#freshPill')) $('#freshPill').hidden = true;
  cleanup.forEach(f => { try { f(); } catch {} }); cleanup = [];
  liveEng?.stop();
  const name = (location.hash.slice(1) || 'home').split('-')[0];
  const fn = VIEWS[name] || home;
  $$('#tabs a, #prefsLink').forEach(a => a.toggleAttribute('aria-current', a.getAttribute('href') === '#' + name));
  const v = $('#view'); v.innerHTML = '';
  fn(v);
  scrollTo(0, 0);
  try { const n = S.games.length ? dueCount() : 0, b = $('#opBadge'); if (b) { b.hidden = !n; b.textContent = n; } } catch {}
}
const go = h => { if (location.hash === '#' + h) route(); else location.hash = h; };
const CTX = { S, setPref: (k, v) => { S.prefs[k] = v; ls.set('prefs', S.prefs); }, lite, getLive, go, openGame: id => openGame(id), cleanup: f => cleanup.push(f), curTc, tcChips, bindTcChips };
initTrain(CTX); initOpenings(CTX); initLearn(CTX);

// ———————————————————— عناصر مشتركة ————————————————————
const RES_AR = { win: 'ف', loss: 'خ', draw: 'ت' };
const resBadge = r => `<span class="res ${r}" title="${{ win: 'فوز', loss: 'خسارة', draw: 'تعادل' }[r]}">${RES_AR[r]}</span>`;
const wdlBar = o => o.n ? `<div class="wdl" title="فوز ${o.w} · تعادل ${o.d} · خسارة ${o.l}"><i class="w" style="width:${pct(o.w, o.n)}%"></i><i class="d" style="width:${pct(o.d, o.n)}%"></i><i class="l" style="width:${pct(o.l, o.n)}%"></i></div>` : '';
const TC_COLOR = { rapid: '#81b64c', blitz: '#f0c02f', bullet: '#e8432f', daily: '#5b8bb4' };
const myAcc = g => { const r = S.analyses[g.id] ? lite(g.id) : null; return r ? r.sum[g.color].acc : g.acc; };

function needData(v) {
  if (S.games.length) return false;
  v.innerHTML = `<div class="empty card"><h2>ما في مباريات للحين</h2><p>اربط حسابك في chess.com أو ارفع ملفات PGN عشان نبدأ.</p><a class="btn" href="#account">ربط الحساب</a></div>`;
  return true;
}

function bars(rows) { // rows: [{label, value 0..100, text, color}]
  return `<div class="bars">${rows.map(r => `<div class="bar"><span>${r.label}</span><div class="meter"><i style="width:${Math.max(0, Math.min(100, r.value || 0))}%;${r.color ? `background:${r.color}` : ''}"></i></div><span class="v">${r.text}</span></div>`).join('')}</div>`;
}

// مخطط التقييم: رسم مستقل لكل نوع وقت، وكل رسم بمقياسه
const RANGES = [['3m', '٣ شهور', 91], ['1y', 'سنة', 365], ['all', 'الكل', 0]];
function ratingCharts(box, byClass) {
  const order = ['rapid', 'blitz', 'bullet', 'daily'];
  const kinds = order.filter(k => byClass[k]?.series.length >= (k === 'daily' ? 10 : 2));
  const rng = ls.get('rRange', 'all');
  if (!kinds.length) { box.innerHTML = '<p class="mute">ما في بيانات كافية.</p>'; return; }
  const days = RANGES.find(r => r[0] === rng)?.[2] || 0;
  box.innerHTML = kinds.map(k => `<div class="rc" data-k="${k}"><div class="rchead"><b style="color:${TC_COLOR[k]}">${TCLASS[k]}</b><span class="rcnum"></span></div><svg class="chart sm"></svg></div>`).join('');
  for (const k of kinds) {
    const el = $(`.rc[data-k="${k}"]`, box), svg = $('svg', el);
    const all = byClass[k].series, tEnd = all.at(-1).t;
    let sr = days ? all.filter(p => p.t >= tEnd - days * 864e5) : all;
    if (sr.length < 2) sr = all.slice(-2);
    const first = sr[0].v, last = sr.at(-1).v, peak = Math.max(...sr.map(p => p.v)), d = last - first;
    $('.rcnum', el).innerHTML = `<b>${S.stats?.[k] ?? last}</b> <span class="${d >= 0 ? 'win' : 'loss'}">${d >= 0 ? '+' : ''}${d}</span> <span class="mute small">· أعلى ${peak} · ${sr.length} مباراة</span>`;
    const draw = () => {
      const W = svg.clientWidth || 600, H = 170, P = { l: 44, r: 12, t: 10, b: 24 };
      const t0 = sr[0].t, t1 = tEnd;
      let v0 = Math.min(...sr.map(p => p.v)), v1 = peak;
      const pad = Math.max(15, (v1 - v0) * 0.12); v0 = Math.floor((v0 - pad) / 25) * 25; v1 = Math.ceil((v1 + pad) / 25) * 25;
      const x = t => P.l + ((t - t0) / (t1 - t0 || 1)) * (W - P.l - P.r);
      const y = v => H - P.b - ((v - v0) / (v1 - v0 || 1)) * (H - P.t - P.b);
      const step = [25, 50, 100, 200].find(s => (v1 - v0) / s <= 4) || 250;
      let g = '';
      for (let v = Math.ceil(v0 / step) * step; v <= v1; v += step) g += `<line x1="${P.l}" x2="${W - P.r}" y1="${y(v)}" y2="${y(v)}" stroke="currentColor" opacity=".1"/><text x="${P.l - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
      const span = t1 - t0, n = Math.max(2, Math.min(6, Math.floor(W / 110)));
      for (let i = 0; i <= n; i++) { const t = t0 + span * i / n, dd = new Date(t); g += `<text x="${x(t)}" y="${H - 5}" text-anchor="${i === 0 ? 'start' : i === n ? 'end' : 'middle'}">${span < 120 * 864e5 ? `${dd.getDate()}/${dd.getMonth() + 1}` : `${dd.getMonth() + 1}/${String(dd.getFullYear()).slice(2)}`}</text>`; }
      const pts = sr.map(p => `${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
      const c = TC_COLOR[k];
      g += `<polygon fill="${c}" opacity=".12" points="${x(t0)},${H - P.b} ${pts} ${x(t1)},${H - P.b}"/><polyline fill="none" stroke="${c}" stroke-width="2.2" stroke-linejoin="round" points="${pts}"/><circle cx="${x(t1)}" cy="${y(last)}" r="4" fill="${c}"/>`;
      g += `<g class="hov" style="display:none"><line y1="${P.t}" y2="${H - P.b}" stroke="currentColor" opacity=".35"/><circle r="4" fill="${c}" stroke="#fff" stroke-width="1.5"/><text class="tip" y="${P.t + 12}"></text></g>`;
      svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = g;
      const hov = $('.hov', svg);
      svg.onpointermove = e => {
        const r = svg.getBoundingClientRect(), mx = (e.clientX - r.left) * W / r.width;
        let best = sr[0]; for (const p of sr) if (Math.abs(x(p.t) - mx) < Math.abs(x(best.t) - mx)) best = p;
        const px = x(best.t), dd = new Date(best.t);
        hov.style.display = ''; $('line', hov).setAttribute('x1', px); $('line', hov).setAttribute('x2', px);
        $('circle', hov).setAttribute('cx', px); $('circle', hov).setAttribute('cy', y(best.v));
        const tip = $('.tip', hov); tip.textContent = `${best.v} · ${dd.getDate()}/${dd.getMonth() + 1}/${dd.getFullYear()}`;
        tip.setAttribute('x', px > W / 2 ? px - 8 : px + 8); tip.setAttribute('text-anchor', px > W / 2 ? 'end' : 'start');
      };
      svg.onpointerleave = () => (hov.style.display = 'none');
    };
    const ro = new ResizeObserver(draw); ro.observe(svg); cleanup.push(() => ro.disconnect());
  }
}

// ———————————————————— لوحتي ————————————————————
function home(v) {
  if (needData(v)) return;
  const IA = insights('all'), I = insights(), TC = curTc();
  const tcs = Object.entries(IA.byClass).filter(([k]) => k !== 'daily').sort((a, b) => (b[0] === 'rapid') - (a[0] === 'rapid') || b[1].n - a[1].n);
  const main = tcs[0];
  const last = S.games[0];
  const unanalyzed = S.games.filter(g => !S.analyses[g.id]).length;
  v.innerHTML = `
  <section class="hero">
    <div>
      <p class="mute">أهلاً ${esc(S.demo ? 'demo_player' : S.user)} · القراءة من مباريات ${tcLabel(TC)}</p>
      <h1>${I.sw.W[0] ? `أكثر شي يضيّع عليك نقاط: ${esc(I.sw.W[0].t.replace(/^[^:]*: /, ''))}` : 'مستواك ماشي بثبات'}</h1>
      <p class="mute">${esc(I.sw.W[0]?.d || '')}</p>
      <div class="grid g3" style="margin-top:20px">
        ${tcs.map(([k, o]) => `<div class="stat"><span class="lab">${TCLASS[k]}</span><span class="big" style="color:${TC_COLOR[k]}">${fmt(S.stats?.[k] ?? o.last)}</span><span class="small mute">${o.n} مباراة · أعلى ${fmt(o.peak)}${o.first && o.last ? ` · <b class="${o.last >= o.first ? 'win' : 'loss'}">${o.last >= o.first ? '+' : ''}${o.last - o.first}</b>` : ''}</span></div>`).join('')}
      </div>
      <div class="row" style="margin-top:22px">
        <a class="btn" href="#insights">نقاط القوة والضعف</a>
        <a class="btn ghost" href="#plan" style="color:#ecebe8;background:#ffffff14;border-color:#ffffff22">خطة التطوير</a>
        ${(() => { const n = dueCount(); return n ? `<a class="btn ghost" href="#openings" style="color:#ecebe8;background:#ffffff14;border-color:#ffffff22">تدريب الافتتاح اليوم (${n})</a>` : ''; })()}
      </div>
    </div>
    <div class="hero-board"><div class="boardwrap" id="heroBoard"></div><p class="small mute" style="text-align:center;margin-top:8px">آخر مباراة: ضد ${esc(last.opp)} · ${fmtDate(last.end)}</p></div>
  </section>

  <section class="sec grid g2">
    <div class="card"><h2>نقاط قوتك <span class="small mute">(${tcLabel(TC)})</span></h2><ul class="sw">${I.sw.S.slice(0, 4).map(s => `<li><b>${esc(s.t)}</b><span>${esc(s.d)}</span></li>`).join('') || '<li><span>حلّل مباريات أكثر عشان تبان.</span></li>'}</ul></div>
    <div class="card"><h2>نقاط ضعفك <span class="small mute">(${tcLabel(TC)})</span></h2><ul class="sw weak">${I.sw.W.slice(0, 4).map(s => `<li><b>${esc(s.t)}</b><span>${esc(s.d)}</span></li>`).join('') || '<li><span>ما بان شي واضح للحين.</span></li>'}</ul></div>
  </section>

  <section class="sec card">
    <div class="spread"><h2>تطور تقييمك</h2><div class="chips" id="rrange">${RANGES.map(([k, t]) => `<button type="button" class="chip" data-r="${k}" aria-pressed="${ls.get('rRange', 'all') === k}">${t}</button>`).join('')}</div></div>
    <div id="rcharts" class="rcharts"></div>
  </section>

  <section class="sec grid g2">
    <div class="card">
      <div class="spread"><h2>آخر المباريات</h2><a href="#games">الكل</a></div>
      <table><tbody>${S.games.slice(0, 6).map(g => `<tr class="click" data-id="${esc(g.id)}"><td>${resBadge(g.res)}</td><td>${esc(g.opp)} <span class="mute small">${fmt(g.oppElo)}</span></td><td class="small mute">${esc(g.opening)}</td><td class="num">${myAcc(g) != null ? fmt1(myAcc(g)) + '%' : '—'}</td></tr>`).join('')}</tbody></table>
    </div>
    <div class="card">
      <h2>تحليل المحرك</h2>
      <p>${Object.keys(S.analyses).length ? `محلّل ${S.games.length - unanalyzed} من ${S.games.length} مباراة.` : 'ما حللنا أي مباراة للحين.'} كل ما حللت أكثر، صارت نقاط القوة والضعف أدق.</p>
      ${I.engine ? bars([
        { label: 'الدقة', value: I.engine.acc, text: fmt1(I.engine.acc) + '%' },
        { label: 'الافتتاح', value: I.engine.phases.open.acc, text: fmt1(I.engine.phases.open.acc) + '%' },
        { label: 'وسط اللعب', value: I.engine.phases.mid.acc, text: fmt1(I.engine.phases.mid.acc) + '%' },
        { label: 'النهايات', value: I.engine.phases.end.acc, text: fmt1(I.engine.phases.end.acc) + '%' },
      ]) : ''}
      <div class="row" style="margin-top:16px">
        <button type="button" id="an10" ${unanalyzed ? '' : 'disabled'}>حلّل آخر ${Math.min(10, unanalyzed) || 10} مباريات</button>
        <button type="button" class="ghost" id="anAll" ${unanalyzed ? '' : 'disabled'}>حلّل الكل (${unanalyzed})</button>
      </div>
    </div>
  </section>`;
  const b = new Board($('#heroBoard'), S.prefs);
  const r = review(last.id);
  const c = new Chess(); last.sans.forEach(s => c.move(s));
  if (last.color === 'b') b.flip('black');
  const lm = r?.moves.at(-1);
  b.show(c.fen(), { interactive: false, lastMove: lm ? [lm.from, lm.to] : undefined, icon: lm ? { sq: lm.to, cls: lm.cls } : null });
  b.setEvalBar(null, true);
  ratingCharts($('#rcharts'), IA.byClass);
  $$('#rrange .chip').forEach(c => (c.onclick = () => { ls.set('rRange', c.dataset.r); $$('#rrange .chip').forEach(x => x.setAttribute('aria-pressed', x === c)); ratingCharts($('#rcharts'), IA.byClass); }))
  $$('tr[data-id]', v).forEach(tr => (tr.onclick = () => openGame(tr.dataset.id)));
  $('#an10').onclick = () => enqueue(S.games.filter(g => !S.analyses[g.id]).slice(0, 10).map(g => g.id));
  $('#anAll').onclick = () => enqueue(S.games.filter(g => !S.analyses[g.id]).map(g => g.id));
  const re = () => freshPill('تحليل جديد جاهز · اعرض'); document.addEventListener('analyzed', re); cleanup.push(() => document.removeEventListener('analyzed', re));
}

function openGame(id) { S.current = id; ls.set('current', id); go('review'); }

// ———————————————————— مبارياتي ————————————————————
function games(v) {
  if (needData(v)) return;
  const f = ls.get('gfilter', { tc: 'all', res: 'all', color: 'all' });
  const chips = (key, opts) => opts.map(([val, lab]) => `<button type="button" class="chip" data-k="${key}" data-v="${val}" aria-pressed="${f[key] === val}">${lab}</button>`).join('');
  const tcs = [...new Set(S.games.map(g => g.tclass))];
  const list = S.games.filter(g => (f.tc === 'all' || g.tclass === f.tc) && (f.res === 'all' || g.res === f.res) && (f.color === 'all' || g.color === f.color));
  const LIMIT = 300;
  v.innerHTML = `
    <div class="spread"><h1>مبارياتي</h1><span class="mute">${list.length} مباراة</span></div>
    <div class="filters">${chips('tc', [['all', 'الكل'], ...tcs.map(t => [t, TCLASS[t]])])}</div>
    <div class="filters">${chips('res', [['all', 'كل النتائج'], ['win', 'فوز'], ['loss', 'خسارة'], ['draw', 'تعادل']])} ${chips('color', [['all', 'اللونين'], ['w', 'بالأبيض'], ['b', 'بالأسود']])}</div>
    <div class="card" style="padding:8px">
    <table class="stack"><thead><tr><th></th><th>الخصم</th><th>الافتتاحية</th><th>النوع</th><th class="num">النقلات</th><th class="num">دقتي</th><th>التاريخ</th><th></th></tr></thead>
    <tbody>${list.slice(0, LIMIT).map(g => `<tr class="click" data-id="${esc(g.id)}"><td>${resBadge(g.res)}</td><td><b>${esc(g.opp)}</b> <span class="mute small">${fmt(g.oppElo)}</span> <span class="small mute" title="${g.color === 'w' ? 'لعبت بالأبيض' : 'لعبت بالأسود'}">${g.color === 'w' ? '(أنت أبيض)' : '(أنت أسود)'}</span></td><td class="small">${esc(g.opening)}</td><td class="small">${TCLASS[g.tclass]} <span class="mute">${esc(g.tc)}</span></td><td class="num">${Math.ceil(g.sans.length / 2)}</td><td class="num">${myAcc(g) != null ? fmt1(myAcc(g)) + '%' : '—'}</td><td class="small mute">${fmtDate(g.end)}</td><td>${S.analyses[g.id] ? '' : '<span class="tag">غير محلّلة</span>'}</td></tr>`).join('')}</tbody></table>
    ${list.length > LIMIT ? `<p class="mute small" style="padding:8px">يعرض أحدث ${LIMIT}. استخدم الفلاتر للباقي.</p>` : ''}
    </div>`;
  $$('.chip', v).forEach(c => (c.onclick = () => { f[c.dataset.k] = c.dataset.v; ls.set('gfilter', f); route(); }));
  $$('tr[data-id]', v).forEach(tr => (tr.onclick = () => openGame(tr.dataset.id)));
  addEventListener('claude:export', ex); cleanup.push(() => removeEventListener('claude:export', ex));
  function ex(e) { e.detail?.setRows?.('table', list.map(g => ({ النتيجة: g.res, الخصم: g.opp, التقييم: g.oppElo, الافتتاحية: g.opening, النوع: g.tc, التاريخ: fmtDate(g.end), الرابط: g.url }))); }
}

// ———————————————————— مراجعة المباراة ————————————————————
function reviewView(v) {
  if (needData(v)) return;
  const g = byId(S.current) || S.games[0];
  S.current = g.id;
  let r = review(g.id);
  const fens = [new Chess().fen()];
  { const c = new Chess(); for (const s of g.sans) { c.move(s); fens.push(c.fen()); } }
  const n = g.sans.length;
  let p = n, explore = null; // explore: {chess, fens:[], base}
  let tr = null, kmTab = 'me'; // tr: وضع «جرّب» {list, i, tries, solved, busy}
  const BAD = ['blunder', 'mistake', 'miss'];
  const whyCache = {};
  const whyOf = m => whyCache[m.ply] || (whyCache[m.ply] = explainMistake(m, ev(m.ply), ev(m.ply + 1)));
  const moveNo = m => `${Math.floor(m.ply / 2) + 1}${m.color === 'w' ? '.' : '...'}`;
  const top = g.color === 'w' ? 'b' : 'w';
  const name = c => (c === 'w' ? g.white : g.black), elo = c => (c === 'w' ? g.wElo : g.bElo);
  v.innerHTML = `
  <div class="review">
    <div class="boardcol">
      <div class="player" id="pTop"></div>
      <div class="boardwrap" id="rb"></div>
      <div class="player" id="pBot"></div>
      <div class="nav" id="nav"></div>
    </div>
    <div class="side">
      <div class="card" style="padding:14px">
        <div class="spread"><h2 style="margin:0">مراجعة المباراة</h2><span class="small mute">${TCLASS[g.tclass]} ${esc(g.tc)} · ${fmtDate(g.end)}</span></div>
        <p class="small mute" style="margin:6px 0 0">${esc(g.white)} ضد ${esc(g.black)} · ${esc(g.result)} · ${esc(TERM[g.term] || '')} · ${esc(g.opening)}${g.url ? ` · <a href="${esc(g.url)}" target="_blank" rel="noopener">على chess.com</a>` : ''}</p>
      </div>
      <div id="rvBody"></div>
    </div>
  </div>`;
  const board = new Board($('#rb'), S.prefs, { onUserMove: userMove });
  if (S.prefs.autoflip && g.color === 'b') board.flip('black');
  const ev = i => (S.analyses[g.id] ? unpack([S.analyses[g.id].evals[i]])[0] : null);

  function body() {
    const el = $('#rvBody');
    if (!r) {
      const queued = S.queue.includes(g.id) || S.running && !S.analyses[g.id];
      el.innerHTML = `<div class="card"><h3>المباراة غير محلّلة</h3><p class="mute">التحليل يشتغل في متصفحك بمحرك Stockfish. ياخذ تقريباً ${Math.round(n * 0.4)} ثانية.</p><button type="button" id="doAn">${queued ? 'في الطابور…' : 'حلّل المباراة'}</button></div><div class="moves" id="mv" style="margin-top:12px"></div>`;
      $('#doAn').onclick = () => { enqueue([g.id], true); $('#doAn').textContent = 'جاري التحليل…'; $('#doAn').disabled = true; };
    } else {
      const sw = r.sum.w, sb = r.sum.b;
      el.innerHTML = `
      <div class="card" style="padding:14px">
        <svg class="evalgraph" id="eg" role="img" aria-label="مخطط التقييم"></svg>
        <div class="acc-row" style="margin-top:12px">
          <div class="acc-box w"><div class="small">${esc(g.white)}</div><div class="big">${fmt1(sw.acc)}</div><div class="small">الدقة</div></div>
          <div class="acc-box b"><div class="small">${esc(g.black)}</div><div class="big">${fmt1(sb.acc)}</div><div class="small">الدقة</div></div>
        </div>
        <details style="margin-top:10px"><summary class="small" style="cursor:pointer">تفاصيل التصنيف</summary>
        <table class="summary"><tbody>${CLASS_ORDER.map(k => `<tr><td class="num">${sw.counts[k]}</td><td>${classIcon(k)} ${CLASSES[k].ar}</td><td class="num">${sb.counts[k]}</td></tr>`).join('')}</tbody></table></details>
      </div>
      <div class="coach" id="coach"></div>
      <div class="card km" id="km"></div>
      <div class="lines" id="lines"></div>
      <div class="moves" id="mv"></div>`;
      evalGraph();
      renderKM();
    }
    $('#nav').innerHTML = navButtons();
    $('#nav').onclick = e => { const k = e.target.closest('button')?.dataset.k; if (k) nav(k); };
    $('#mv').innerHTML = g.sans.map((s, i) => {
      const m = r?.moves[i];
      return `${i % 2 === 0 ? `<span class="n">${i / 2 + 1}.</span>` : ''}<button type="button" data-p="${i + 1}">${m && S.prefs.icons ? classIcon(m.cls) : ''}${esc(s)}</button>`;
    }).join('');
    $('#mv').onclick = e => { const b = e.target.closest('button[data-p]'); if (b) { explore = null; if (tr) endTry(true); if (Math.abs(+b.dataset.p - p) > 1) board._shown = false; set(+b.dataset.p, false); } };
    set(p, false);
  }

  function evalGraph() {
    const svg = $('#eg'); if (!svg) return;
    const draw = () => {
      const W = svg.clientWidth || 400, H = 80;
      const pts = fens.map((_, i) => [i, winPct(ev(i)?.lines?.[0])]);
      const x = i => (i / Math.max(1, n)) * W, y = w => H - (w / 100) * H;
      const path = `M0,${H} ` + pts.map(([i, w]) => `L${x(i).toFixed(1)},${y(w).toFixed(1)}`).join(' ') + ` L${W},${H} Z`;
      const marks = r.moves.filter(m => ['blunder', 'mistake', 'miss', 'brilliant', 'great'].includes(m.cls)).map(m => `<circle cx="${x(m.ply + 1)}" cy="${y(winPct(ev(m.ply + 1)?.lines?.[0]))}" r="3.5" fill="${CLASSES[m.cls].color}" stroke="#fff" stroke-width="1"/>`).join('');
      svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      svg.innerHTML = `<path d="${path}" fill="#f2f1ee"/><line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="#888" stroke-dasharray="3 3"/>${marks}<line id="egcur" x1="0" x2="0" y1="0" y2="${H}" stroke="#81b64c" stroke-width="2"/>`;
      cur();
    };
    const cur = () => { const l = $('#egcur'); if (l) { const xx = (p / Math.max(1, n)) * (svg.clientWidth || 400); l.setAttribute('x1', xx); l.setAttribute('x2', xx); } };
    svg.onclick = e => { const rc = svg.getBoundingClientRect(); explore = null; set(Math.round(((e.clientX - rc.left) / rc.width) * n), false); };
    const ro = new ResizeObserver(draw); ro.observe(svg); cleanup.push(() => ro.disconnect());
    svg._cur = cur;
  }

  function players(clockAt) {
    const clk = c => { if (!g.clocks?.length) return ''; let i = clockAt - 1; while (i >= 0 && (i % 2 === 0) !== (c === 'w')) i--; return fmtClock(i >= 0 ? g.clocks[i] : g.base); };
    const pl = c => `<span>${c === 'w' ? '○' : '●'} ${esc(name(c))} <span class="mute small">${fmt(elo(c))}</span></span>${g.clocks?.length ? `<span class="clk">${clk(c)}</span>` : ''}`;
    const flipped = board.orientation === 'black';
    $('#pTop').innerHTML = pl(flipped ? 'w' : 'b');
    $('#pBot').innerHTML = pl(flipped ? 'b' : 'w');
  }

  function set(np, sound = true) {
    np = Math.max(0, Math.min(n, np));
    if (sound && np === p + 1) { const c = new Chess(fens[p]); const m = c.move(g.sans[p]); moveSound(m, c); }
    p = np;
    const m = r?.moves[p - 1];
    const lm = (() => { if (!p) return undefined; const c = new Chess(fens[p - 1]); const mm = c.move(g.sans[p - 1]); return [mm.from, mm.to]; })();
    const arrows = [];
    if (r && S.prefs.arrows) {
      if (m && m.bestUci && m.bestUci !== m.uci && ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(m.cls)) arrows.push({ orig: m.bestUci.slice(0, 2), dest: m.bestUci.slice(2, 4), brush: 'green' });
      const nb = ev(p)?.lines?.[0]?.pv?.[0];
      if (nb && p < n) arrows.push({ orig: nb.slice(0, 2), dest: nb.slice(2, 4), brush: 'blue' });
    }
    board.show(fens[p], { lastMove: lm, icon: m ? { sq: m.to, cls: m.cls } : null, arrows });
    board.setEvalBar(r ? ev(p)?.lines?.[0] : null, !r);
    players(p);
    $$('#mv button').forEach(b => b.toggleAttribute('aria-current', +b.dataset.p === p));
    const cb = $('#mv button[aria-current]'), box = $('#mv');
    if (cb && box) { const t = cb.offsetTop; if (t < box.scrollTop || t > box.scrollTop + box.clientHeight - 36) box.scrollTop = t - box.clientHeight / 2; } else if (box && !p) box.scrollTop = 0;
    $('#eg')?._cur?.();
    if (r) {
      const W = m && BAD.includes(m.cls) ? whyOf(m) : null;
      $('#coach').innerHTML = m ? `${classIcon(m.cls)}<div><b style="color:${CLASSES[m.cls].color}">${moveNo(m)} ${nota(m.san)} · ${CLASSES[m.cls].ar}</b>${W ? `${W.why.map(t => `<span class="why">${nota(t)}</span>`).join('')}${W.best ? `<span class="why best">${nota(W.best)}</span>` : ''}${m.color === g.color ? `<button type="button" class="sm" id="tryHere" style="margin-top:8px">جرّبها بنفسك</button>` : ''}` : `<span>${esc(explain(m))}</span>`}</div>` : `<div><b>بداية المباراة</b><span class="mute">استخدم الأسهم أو اضغط على أي نقلة.</span></div>`;
      $('#coach').onclick = null;
      if ($('#tryHere')) $('#tryHere').onclick = () => { const L = mineList(); startTry(L, Math.max(0, L.indexOf(m))); };
      const e = ev(p);
      $('#lines').innerHTML = (e?.lines || []).slice(0, S.prefs.lines).map(l => `<div><span class="ev">${evalText(l)}</span><span>${esc(pvToSan(fens[p], l.pv, 6).join(' '))}</span></div>`).join('');
    }
  }

  // لما تحرك قطعة بنفسك: نطلع من المباراة ونحلل الموقف الجديد
  function userMove(mv, chess) {
    if (tr) return tryMove(mv, chess);
    if (!explore) explore = { base: p, fens: [fens[p]] };
    explore.fens.push(chess.fen());
    board.show(chess.fen(), { lastMove: [mv.from, mv.to] });
    $$('#mv button').forEach(b => b.removeAttribute('aria-current'));
    if ($('#coach')) $('#coach').innerHTML = `<div><b>تحليل حر</b><span class="mute">أنت تجرب نقلات خارج المباراة. </span><button type="button" class="ghost sm" id="backGame">رجوع للمباراة</button></div>`;
    $('#backGame') && ($('#backGame').onclick = () => { explore = null; set(p, false); });
    liveEval(chess.fen());
  }
  function liveEval(fen) {
    const eng = getLive(); eng.stop();
    eng.analyze(fen, { depth: 18, multipv: S.prefs.lines, onInfo: lines => {
      if (!explore) return;
      board.setEvalBar(lines[0]);
      if ($('#lines')) $('#lines').innerHTML = lines.slice(0, S.prefs.lines).map(l => `<div><span class="ev">${evalText(l)}</span><span>${esc(pvToSan(fen, l.pv, 6).join(' '))}</span><span class="mute">d${l.depth}</span></div>`).join('');
    } });
  }

  // ———— اللحظات الحاسمة ————
  function mineList() { return r ? r.moves.filter(m => BAD.includes(m.cls) && m.color === g.color) : []; }
  function theirList() { return r ? r.moves.filter(m => BAD.includes(m.cls) && m.color !== g.color) : []; }
  function renderKM() {
    const el = $('#km'); if (!el || !r) return;
    const mine = mineList(), theirs = theirList();
    const L = kmTab === 'me' ? mine : theirs;
    const solved = ls.get('kmSolved', {});
    el.innerHTML = `
      <div class="spread"><h3 style="margin:0">اللحظات الحاسمة</h3>${mine.length ? `<button type="button" class="sm" id="kmAll">جرّب لحظاتي (${mine.length})</button>` : ''}</div>
      <div class="chips" style="margin:10px 0 6px">
        <button type="button" class="chip" data-t="me" aria-pressed="${kmTab === 'me'}">أخطائي <span class="cnt">${mine.length}</span></button>
        <button type="button" class="chip" data-t="op" aria-pressed="${kmTab === 'op'}">أخطاء الخصم <span class="cnt">${theirs.length}</span></button>
      </div>
      ${kmTab === 'op' && theirs.length ? `<p class="small mute" style="margin:0 0 6px">هذي الفرص اللي عطاك إياها الخصم. شوف إذا استغليتها ولا لا.</p>` : ''}
      <div class="kmlist">${L.map(m => {
        const W = kmTab === 'me' ? whyOf(m) : null, nx = r.moves[m.ply + 1];
        const P = kmTab === 'op' ? punish(m, ev(m.ply + 1)) : null;
        const used = P && nx ? (nx.uci === P.uci || ['best', 'excellent', 'great', 'brilliant'].includes(nx.cls) ? '<span class="ktag ok">استغليتها</span>' : `<span class="ktag no">فاتتك · لعبت <bdi dir="ltr">${esc(nx.san)}</bdi></span>`) : '';
        const ok = kmTab === 'me' && solved[g.id + ':' + m.ply] ? '<span class="ktag ok">حلّيتها</span>' : '';
        return `<button type="button" class="kmi" data-ply="${m.ply}">${classIcon(m.cls)}<span class="kmt"><span><b>${moveNo(m)} ${nota(m.san)}</b> <span class="mute small">${CLASSES[m.cls].ar}</span> ${used}${ok}</span><span class="small">${nota(P ? P.text : (W.why[0] || W.best || explain(m)))}</span></span></button>`;
      }).join('') || `<p class="mute small">${kmTab === 'me' ? 'ما في أخطاء كبيرة في هالمباراة. شغل نظيف.' : 'الخصم ما غلط غلطة كبيرة.'}</p>`}</div>`;
    el.onclick = e => {
      const t = e.target.closest('[data-t]'); if (t) { kmTab = t.dataset.t; renderKM(); return; }
      if (e.target.closest('#kmAll')) { startTry(mine, 0); return; }
      const b = e.target.closest('.kmi'); if (!b) return;
      if (tr) endTry(true);
      explore = null; board._shown = false; set(+b.dataset.ply + 1, false);
    };
  }

  const myCg = g.color === 'w' ? 'white' : 'black';
  const PIECE = { p: 'البيدق', n: 'الحصان', b: 'الفيل', r: 'القلعة', q: 'الوزير', k: 'الملك' };
  function startTry(list, i) {
    if (!list.length) return;
    explore = null; tr = { list, i, tries: 0, solved: 0, busy: false, shown: false };
    showTry();
  }
  function showTry() {
    const m = tr.list[tr.i];
    tr.tries = 0; tr.shown = false; tr.busy = false;
    p = m.ply; board._shown = false;
    if (board.orientation !== (g.color === 'w' ? 'white' : 'black')) board.flip();
    const lm = (() => { if (!p) return undefined; const c = new Chess(fens[p - 1]); const mm = c.move(g.sans[p - 1]); return [mm.from, mm.to]; })();
    board.show(fens[p], { lastMove: lm, onlyColor: myCg });
    board.setEvalBar(null, true);
    players(p);
    $$('#mv button').forEach(b => b.toggleAttribute('aria-current', +b.dataset.p === p));
    $('#eg')?._cur?.();
    $('#lines').innerHTML = '';
    tryCoach(`<b>جرّب · ${tr.i + 1} من ${tr.list.length}</b><span>في المباراة لعبت <bdi dir="ltr">${esc(m.san)}</bdi> وكانت ${CLASSES[m.cls].ar}. دوّر على نقلة أحسن ${g.color === 'w' ? 'للأبيض' : 'للأسود'}.</span>`);
  }
  const retry = m => setTimeout(() => { if (tr && tr.list[tr.i] === m && !tr.shown) board.show(fens[p], { onlyColor: myCg }); }, 1400);
  function tryCoach(html, cls) {
    const last = tr.i >= tr.list.length - 1;
    $('#coach').innerHTML = `${cls ? classIcon(cls) : ''}<div>${html}<div class="btnrow" style="margin-top:10px">
      <button type="button" class="ghost sm" data-a="hint">تلميح</button>
      <button type="button" class="ghost sm" data-a="sol">الحل</button>
      <button type="button" class="sm" data-a="next">${last ? 'خلصت' : 'اللحظة التالية'}</button>
      <button type="button" class="ghost sm" data-a="exit">خروج</button></div></div>`;
    $('#coach').onclick = e => {
      const a = e.target.closest('[data-a]')?.dataset.a; if (!a || !tr) return;
      const m = tr.list[tr.i];
      if (a === 'hint') {
        if (tr.shown) return;
        const pc = new Chess(m.fenBefore).get(m.bestUci.slice(0, 2));
        board.show(fens[p], { onlyColor: myCg, arrows: [{ orig: m.bestUci.slice(0, 2), brush: 'yellow' }] });
        tr.tries++; toast(`حرّك ${PIECE[pc?.type] || 'القطعة'} اللي على ${m.bestUci.slice(0, 2)}`);
      }
      if (a === 'sol') reveal();
      if (a === 'next') { if (last) finishTry(); else { tr.i++; showTry(); } }
      if (a === 'exit') endTry();
    };
  }
  async function tryMove(mv, chess) {
    const m = tr.list[tr.i]; if (tr.busy || tr.shown) return;
    const uci = mv.from + mv.to + (mv.promotion || '');
    const fen = chess.fen();
    board.show(fen, { lastMove: [mv.from, mv.to], interactive: false });
    if (uci === m.uci) {
      tr.tries++; play('wrong');
      tryCoach(`<b style="color:${CLASSES[m.cls].color}">هذي نفس نقلة المباراة</b><span class="why">${nota(whyOf(m).why[0] || 'هذي النقلة ضيّعت عليك.')}</span><span class="mute">جرّب نقلة ثانية.</span>`, m.cls);
      return retry(m);
    }
    let good = uci === m.bestUci, loss = 0, lineAfter = null;
    if (!good) {
      tr.busy = true;
      tryCoach(`<b>أشيك على نقلتك…</b><span class="mute">لحظة.</span>`);
      const eng = getLive(); eng.stop();
      const res = await eng.analyze(fen, { depth: 14, maxTime: 2500 });
      if (!tr || tr.list[tr.i] !== m) return;
      tr.busy = false;
      lineAfter = res.lines[0];
      loss = Math.max(0, moverPct(ev(m.ply)?.lines?.[0], g.color) - moverPct(lineAfter, g.color));
      good = loss <= 4;
    }
    if (good) {
      tr.shown = true; if (tr.tries === 0) tr.solved++;
      const k = ls.get('kmSolved', {}); if (!k[g.id + ':' + m.ply]) logAct('km'); k[g.id + ':' + m.ply] = 1; ls.set('kmSolved', k);
      play('correct');
      const top = uci === m.bestUci;
      board.setIcon({ sq: mv.to, cls: top ? 'best' : 'excellent' });
      const bestSan = pvToSan(m.fenBefore, [m.bestUci], 1)[0];
      const line = pvToSan(m.fenBefore, ev(m.ply)?.lines?.[0]?.pv || [m.bestUci], 6).join(' ');
      tryCoach(`<b style="color:${CLASSES.best.color}">${top ? 'صح! هذي أفضل نقلة' : 'نقلة زينة!'}</b>${top ? '' : `<span>المحرك يفضّل <bdi dir="ltr">${esc(bestSan)}</bdi> شوي.</span>`}<span class="why best">الخط: <bdi dir="ltr">${esc(line)}</bdi></span>`, top ? 'best' : 'excellent');
      renderKM();
    } else {
      tr.tries++; play('wrong');
      const W = explainMistake({ ...m, uci, san: mv.san }, ev(m.ply), { lines: [lineAfter] });
      tryCoach(`<b style="color:${CLASSES.mistake.color}">مو هذي (−${Math.round(loss)}%)</b>${W.why[0] ? `<span class="why">${nota(W.why[0])}</span>` : ''}<span class="mute">${tr.tries >= 2 ? 'إذا علقت اضغط «تلميح» أو «الحل».' : 'جرّب مرة ثانية.'}</span>`, 'mistake');
      retry(m);
    }
  }
  function reveal() {
    const m = tr.list[tr.i]; tr.shown = true;
    const c = new Chess(fens[p]); const mm = c.move({ from: m.bestUci.slice(0, 2), to: m.bestUci.slice(2, 4), promotion: m.bestUci[4] });
    board.show(c.fen(), { lastMove: [mm.from, mm.to], interactive: false });
    moveSound(mm, c);
    const W = whyOf(m);
    tryCoach(`<b>الحل: <bdi dir="ltr">${esc(mm.san)}</bdi></b>${W.best ? `<span class="why best">${nota(W.best)}</span>` : ''}${W.why[0] ? `<span class="why">وليه نقلتك غلط: ${nota(W.why[0])}</span>` : ''}`, 'best');
  }
  function finishTry() {
    const n2 = tr.list.length, s2 = tr.solved;
    tr = null; renderKM();
    board._shown = false; set(p, false);
    $('#coach').innerHTML = `<div><b>خلصت اللحظات (${n2})</b><span>حلّيت ${s2} من أول محاولة. ${s2 === n2 ? 'ممتاز!' : 'اللي ما ضبطت معك بتطلع لك في «تكتيك».'}</span></div>`;
  }
  function endTry(silent) {
    tr = null; renderKM();
    if (!silent) { board._shown = false; set(p, false); }
  }

  function nav(k) {
    if (k === 'flip') { board.flip(); if (tr) showTry(); else set(p, false); return; }
    if (tr) endTry(true);
    if (explore) { explore = null; }
    if (k === 'first' || k === 'last') board._shown = false;
    set(k === 'first' ? 0 : k === 'prev' ? p - 1 : k === 'next' ? p + 1 : n, k === 'next');
  }
  const key = e => {
    if (e.target.closest('input,textarea,select')) return;
    const map = { ArrowRight: 'next', ArrowLeft: 'prev', ArrowUp: 'first', ArrowDown: 'last', Home: 'first', End: 'last', f: 'flip' };
    if (map[e.key]) { e.preventDefault(); nav(map[e.key]); }
  };
  addEventListener('keydown', key); cleanup.push(() => removeEventListener('keydown', key));
  const onAn = e => { if (e.detail === g.id) { r = review(g.id); body(); } };
  document.addEventListener('analyzed', onAn); cleanup.push(() => document.removeEventListener('analyzed', onAn));
  body();
  if (!r && !S.analyses[g.id] && !S.queue.includes(g.id)) { /* المستخدم يضغط زر التحليل */ }
}

// ———————————————————— القوة والضعف ————————————————————
// ———— متى تغلط؟ (رابيد بس) ————
let WHEN = null;
function whenData() {
  const gs = S.games.filter(g => g.tclass === 'rapid');
  const sig = gs.length + ':' + Object.keys(S.analyses).length;
  if (WHEN?.sig !== sig) WHEN = { sig, d: computeWhen(gs, g => (S.analyses[g.id] && lite(g.id) ? S.analyses[g.id].lite : null)) };
  return WHEN.d;
}
function whenCard() {
  const W = whenData(); if (W.n < 20) return '';
  const panel = (title, sub, arr, val, fmtV, small, tip) => {
    const vals = arr.map(val).filter(x => x != null), mx = Math.max(...vals, 1);
    return `<div><h3 style="margin:0 0 2px">${title}</h3><p class="small mute" style="margin:0 0 10px">${sub}</p><div class="bars">${arr.map(b => { const x = val(b); return `<div class="bar${small(b) ? ' thin' : ''}" title="${esc(tip(b))}"><span>${/^[0-9]/.test(b.label) ? `<bdi dir="ltr">${esc(b.label)}</bdi>` : esc(b.label)}</span><div class="meter"><i style="width:${x == null ? 0 : (x / mx) * 100}%"></i></div><span class="v">${x == null ? '—' : fmtV(x)}</span></div>`; }).join('')}</div></div>`;
  };
  const errTip = b => `${b.moves} نقلة، ${b.errs} غلطة`;
  const gTip = b => `${b.games} مباراة · دقة ${b.a != null ? fmt1(b.a) : '—'}`;
  return `<section class="sec card">
    <h2>متى تغلط؟ <span class="small mute">(رابيد · ${W.n} مباراة محللة)</span></h2>
    ${W.tips.length ? `<ul class="sw weak" style="margin-bottom:18px">${W.tips.map(t => `<li><span>${esc(t.text)}</span></li>`).join('')}</ul>` : ''}
    <div class="grid g2 when">
      ${panel('حسب رقم النقلة', 'أخطاء (خطأ، فادح، فرصة ضائعة) كل ١٠٠ نقلة', W.byMove, b => b.rate, x => x.toFixed(1), b => b.moves < 80, errTip)}
      ${panel('حسب الوقت اللي باقي لك', 'أخطاء كل ١٠٠ نقلة', W.byClock, b => b.rate, x => x.toFixed(1), b => b.moves < 80, errTip)}
      ${panel('حسب وقت اليوم', 'نتيجتك % (بتوقيت جهازك)', W.byHour, b => b.s, x => fmt(x) + '%', b => b.games < 15, gTip)}
      ${panel('حسب ترتيب المباراة في الجلسة', 'نتيجتك % (جلسة = مباريات ورا بعض بفرق أقل من ٤٥ دقيقة)', W.bySess, b => b.s, x => fmt(x) + '%', b => b.games < 15, gTip)}
    </div>
    <p class="small mute" style="margin:12px 0 0">الصفوف الباهتة عينتها صغيرة، لا تعتمد عليها. مرّر على أي صف عشان تشوف العدد.</p>
  </section>`;
}

function insightsView(v) {
  if (needData(v)) return;
  const I = insights(), E = I.engine, T = I.time;
  const opRows = c => I.openings.filter(o => o.color === c && o.n >= 2).slice(0, 8);
  const opTable = c => `<table><thead><tr><th>الافتتاحية</th><th class="num">مباريات</th><th>النتائج</th><th class="num">نتيجتك</th></tr></thead><tbody>${opRows(c).map(o => `<tr><td>${esc(o.name)}</td><td class="num">${o.n}</td><td style="min-width:90px">${wdlBar(o)}</td><td class="num ${o.s >= 55 ? 'win' : o.s <= 45 ? 'loss' : ''}">${fmt(o.s)}%</td></tr>`).join('') || '<tr><td colspan="4" class="mute">ما في بيانات كافية</td></tr>'}</tbody></table>`;
  const lossTotal = Object.values(I.terms.loss).reduce((s, x) => s + x, 0);
  const winTotal = Object.values(I.terms.win).reduce((s, x) => s + x, 0);
  const termBars = (o, tot, color) => bars(Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, c]) => ({ label: TERM[k] || k, value: pct(c, tot), text: pct(c, tot) + '%', color })));
  const totalMine = E ? CLASS_ORDER.reduce((s, k) => s + (E.counts[k] || 0), 0) : 0;
  v.innerHTML = `
  <h1>نقاط القوة والضعف</h1>
  ${tcChips()}
  <p class="mute">من ${I.total.n} مباراة ${tcLabel(curTc())}${E ? `، منها ${E.n} محلّلة بالمحرك` : ''}. نتيجتك العامة ${fmt(I.total.s)}% (فوز ${I.total.w} · تعادل ${I.total.d} · خسارة ${I.total.l}).</p>
  ${!E ? `<div class="card" style="border-color:#f0c02f"><b>حلّل مبارياتك بالمحرك</b> <span class="mute">عشان تطلع الدقة في كل مرحلة، والأخطاء الفادحة، والفرص الضائعة.</span> <a href="#home">من لوحتي</a></div>` : ''}
  <section class="sec grid g2">
    <div class="card"><h2>نقاط قوتك</h2><ul class="sw">${I.sw.S.map(s => `<li><span class="tag">${AREA[s.area]}</span><b>${esc(s.t)}</b><span>${esc(s.d)}</span></li>`).join('') || '<li><span>تحتاج بيانات أكثر.</span></li>'}</ul></div>
    <div class="card"><h2>نقاط ضعفك (مرتبة بالأهمية)</h2><ul class="sw weak">${I.sw.W.map(s => `<li><span class="tag">${AREA[s.area]}</span><b>${esc(s.t)}</b><span>${esc(s.d)}</span></li>`).join('') || '<li><span>ما بان شي واضح للحين.</span></li>'}</ul></div>
  </section>
  ${E ? `<section class="sec grid g2">
    <div class="card"><h2>الدقة حسب مرحلة اللعب</h2>
      ${bars(['open', 'mid', 'end'].map(k => ({ label: { open: 'الافتتاح', mid: 'وسط اللعب', end: 'النهايات' }[k], value: E.phases[k].acc, text: fmt1(E.phases[k].acc) + '%' })))}
      <p class="small mute" style="margin-top:12px">أخطاء كبيرة لكل ١٠٠ نقلة: الافتتاح ${fmt1(E.phases.open.badRate)} · الوسط ${fmt1(E.phases.mid.badRate)} · النهايات ${fmt1(E.phases.end.badRate)}</p>
      ${E.pressure.rate != null ? `<p class="small mute">نسبة الأخطاء الكبيرة لما وقتك قليل ${fmt1(E.pressure.rate)}% مقابل ${fmt1(E.calm.rate)}% لما وقتك مرتاح.</p>` : ''}
    </div>
    <div class="card"><h2>تصنيف نقلاتك</h2>
      ${bars(CLASS_ORDER.map(k => ({ label: `<span class="row" style="gap:6px">${classIcon(k)} ${CLASSES[k].ar}</span>`, value: pct(E.counts[k] || 0, totalMine) * 2, text: String(E.counts[k] || 0), color: CLASSES[k].color })))}
    </div>
  </section>
  <section class="sec grid g3">
    <div class="card stat"><span class="lab">الدقة المتوسطة</span><span class="big">${fmt1(E.acc)}%</span></div>
    <div class="card stat"><span class="lab">أخطاء فادحة لكل مباراة</span><span class="big ${E.blunderPerGame >= 1 ? 'loss' : 'win'}">${fmt1(E.blunderPerGame)}</span></div>
    <div class="card stat"><span class="lab">حسم المباريات الفايزة</span><span class="big">${E.convert.of ? pct(E.convert.won, E.convert.of) + '%' : '—'}</span><span class="small mute">${E.convert.won} من ${E.convert.of}</span></div>
  </section>` : ''}
  <section class="sec grid g2">
    <div class="card"><h2>افتتاحياتك بالأبيض</h2>${opTable('w')}</div>
    <div class="card"><h2>افتتاحياتك بالأسود</h2>${opTable('b')}</div>
  </section>
  <section class="sec grid g2">
    <div class="card"><h2>كيف تخسر</h2>${termBars(I.terms.loss, lossTotal, 'var(--loss)') || '<p class="mute">ما في خسارات</p>'}
      ${I.short?.of ? `<p class="small mute" style="margin-top:12px">${I.short.n} من ${I.short.of} خسارة انتهت قبل النقلة ٢٥.</p>` : ''}</div>
    <div class="card"><h2>كيف تفوز</h2>${termBars(I.terms.win, winTotal, 'var(--win)') || '<p class="mute">ما في فوز</p>'}</div>
  </section>
  ${T?.n ? `<section class="sec card"><h2>إدارة الوقت</h2><div class="grid g4">
    <div class="stat"><span class="lab">خساراتك بالوقت</span><span class="big">${fmt(T.timeoutLossShare)}%</span></div>
    <div class="stat"><span class="lab">وقتك في أول ١٠ نقلات</span><span class="big">${fmt(T.openUse)}%</span><span class="small mute">من وقت المباراة</span></div>
    <div class="stat"><span class="lab">مباريات وصلت فيها لضيق الوقت</span><span class="big">${fmt(T.lowShare)}%</span></div>
    <div class="stat"><span class="lab">نتيجتك في ضيق الوقت</span><span class="big">${fmt(T.lowScore)}%</span><span class="small mute">مقابل ${fmt(T.normalScore)}% بدونه</span></div>
  </div></section>` : ''}
  <section class="sec grid g3">
    <div class="card"><h2>حسب اللون</h2>${bars([{ label: 'بالأبيض', value: I.color.w.s, text: fmt(I.color.w.s) + '%' }, { label: 'بالأسود', value: I.color.b.s, text: fmt(I.color.b.s) + '%' }])}</div>
    <div class="card"><h2>حسب تقييم الخصم</h2>${bars([{ label: 'أقوى منك', value: I.vsElo.higher.s, text: fmt(I.vsElo.higher.s) + '%' }, { label: 'نفس مستواك', value: I.vsElo.equal.s, text: fmt(I.vsElo.equal.s) + '%' }, { label: 'أضعف منك', value: I.vsElo.lower.s, text: fmt(I.vsElo.lower.s) + '%' }])}</div>
    <div class="card"><h2>حسب وقت اليوم</h2>${bars(I.hours.filter(h => h.n).map(h => ({ label: `${h.name} <span class="mute small">(${h.n})</span>`, value: h.s, text: fmt(h.s) + '%' })))}
      ${I.tilt?.after.n ? `<p class="small mute" style="margin-top:12px">بعد خسارة مباشرة: ${fmt(I.tilt.after.s)}% (${I.tilt.after.n} مباراة)</p>` : ''}</div>
  </section>
  ${whenCard()}
  <p class="small mute sec">النسبة = (فوز + نص التعادل) ÷ عدد المباريات. الدقة محسوبة بطريقتنا من تقييم Stockfish، فممكن تختلف شوي عن رقم chess.com.</p>`;
  bindTcChips(v);
}

// ———————————————————— خطة التطوير ————————————————————
function weekKey() { const d = new Date(); const day = (d.getDay() + 1) % 7; d.setDate(d.getDate() - day); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; }
function plan(v) {
  if (needData(v)) return;
  if (S.myPlan && location.hash !== '#plan-auto') myPlan(v); else autoPlan(v);
  bindWeekCard(v);
}

// قياس الأهداف على المباريات من بداية الخطة
function planMetric(k, since) {
  const gs = S.games.filter(g => g.end >= since && g.tclass === 'rapid'); // الخطة للرابيد بس
  const rapid = gs.filter(g => g.tclass === 'rapid');
  switch (k) {
    case 'rapid': { const r = [...S.games].filter(g => g.tclass === 'rapid' && g.myElo).sort((a, b) => b.end - a.end)[0]; return r && r.end >= since ? r.myElo : null; }
    case 'acc': { const an = gs.map(g => [g, S.analyses[g.id] ? lite(g.id) : null]).filter(([g, r]) => r && r.sum[g.color].acc != null); return an.length ? { v: an.reduce((s, [g, r]) => s + r.sum[g.color].acc, 0) / an.length, n: an.length } : null; }
    case 'openAcc': { const an = gs.map(g => [g, S.analyses[g.id] ? lite(g.id) : null]).filter(([g, r]) => r && r.sum[g.color].phases.open); return an.length ? { v: an.reduce((s, [g, r]) => s + r.sum[g.color].phases.open.acc, 0) / an.length, n: an.length } : null; }
    case 'score': return gs.length ? { v: ((gs.filter(g => g.res === 'win').length + gs.filter(g => g.res === 'draw').length / 2) / gs.length) * 100, n: gs.length } : null;
    case 'bpg': { const an = gs.map(g => [g, S.analyses[g.id] ? lite(g.id) : null]).filter(([, r]) => r); return an.length ? { v: an.reduce((s, [g, r]) => s + r.sum[g.color].counts.blunder, 0) / an.length, n: an.length } : null; }
    case 'rapidTimeout': { const L = rapid.filter(g => g.res === 'loss'); return L.length ? { v: (L.filter(g => g.term === 'timeout').length / L.length) * 100, n: L.length } : null; }
    case 'openBl': case 'miss': { const an = gs.map(g => [g, S.analyses[g.id] ? lite(g.id) : null]).filter(([, r]) => r);
      const f = k === 'miss' ? m => m.cls === 'miss' : m => m.ply < 20 && (m.cls === 'blunder' || m.cls === 'miss');
      return an.length ? { v: an.reduce((s, [g, r]) => s + r.moves.filter(m => m.color === g.color && f(m)).length, 0) / an.length, n: an.length } : null; }
    case 'black': { const x = gs.filter(g => g.color === 'b'); return x.length ? { v: ((x.filter(g => g.res === 'win').length + x.filter(g => g.res === 'draw').length / 2) / x.length) * 100, n: x.length } : null; }
    case 'blackE5': { const x = gs.filter(g => g.color === 'b' && g.sans[0] === 'e4' && g.sans[1] === 'e5'); return x.length ? { v: ((x.filter(g => g.res === 'win').length + x.filter(g => g.res === 'draw').length / 2) / x.length) * 100, n: x.length } : null; }
  }
  return null;
}

// نص عربي فيه نقلات شطرنج: نعزل النقلات عشان ما تنقلب مع اتجاه الكتابة
const NOTA = /((?:\.{3})?[A-Za-z0-9][A-Za-z0-9.+#=\-'’]*(?:\s+(?:\.{3})?[A-Za-z0-9][A-Za-z0-9.+#=\-'’]*)*)/;
const nota = t => String(t ?? '').split(NOTA).map((x, i) => (i % 2 ? `<bdi dir="ltr">${esc(x)}</bdi>` : esc(x))).join('');

function lessonCard(l, i) {
  const pctS = l.top.n ? Math.round((l.top.score / l.top.n) * 100) : 0;
  return `<div class="card" style="padding:14px"><div class="boardwrap" id="lb${i}"></div>
    <p style="margin:10px 0 4px;font-weight:700"><bdi dir="ltr">${esc(l.lineText || 'Start')}</bdi></p>
    <p class="small" style="margin:0 0 4px">دورك بـ${l.color === 'w' ? 'الأبيض' : 'الأسود'} · وصلت هالموقف <b>${l.n}</b> مرات</p>
    <p class="small" style="margin:0"><span class="loss">لعبت <bdi dir="ltr">${esc(l.top.san)}</bdi> ${l.top.n} مرات</span> (نتيجتك ${pctS}%) · <span class="win">الأفضل <bdi dir="ltr">${esc(l.bestSan)}</bdi></span>${l.bestPlayed ? ` <span class="mute">(لعبتها ${l.bestPlayed.n})</span>` : ''}</p>
    <button type="button" class="ghost sm" data-train="${i}" style="margin-top:10px">تدرّب عليها</button></div>`;
}

// ———— خطة هالأسبوع: تنبني وتتحدث بروحها من نشاطك وبياناتك ————
const monday = (off = 0) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + off * 7); return d; };
function weekStats(from, to) {
  const gs = S.games.filter(g => g.tclass === 'rapid' && g.end >= from && g.end < to);
  const sc = gs.length ? gs.reduce((s, g) => s + (g.res === 'win' ? 1 : g.res === 'draw' ? 0.5 : 0), 0) / gs.length * 100 : null;
  const accs = gs.map(g => (S.analyses[g.id] ? lite(g.id)?.sum?.[g.color]?.acc : null)).filter(x => x != null);
  const elo = [...gs].sort((a, b) => a.end - b.end).at(-1)?.myElo ?? null;
  return { gs, n: gs.length, sc, acc: accs.length ? accs.reduce((a, b) => a + b, 0) / accs.length : null, elo };
}
function weekCard() {
  if (!S.games.length) return '';
  const start = monday().getTime(), end = start + 7 * 864e5, prev = monday(-1).getTime();
  const A = ls.get('act', {});
  const days = Object.entries(A).filter(([k]) => { const t = new Date(k + 'T00:00').getTime(); return t >= start && t < end; }).map(([, v]) => v);
  const sum = k => days.reduce((s, d) => s + (d[k] || 0), 0);
  const srsDays = days.filter(d => d.srs).length;
  const Wd = ls.get('wood', null);
  const wk = monday().toISOString().slice(0, 10);
  const cycles = Wd && Wd.wk === wk ? Wd.cycles.length : 0;
  const cur = weekStats(start, end), last = weekStats(prev, start);
  let due = 0; try { due = dueCount(); } catch {}
  const R = ls.get('puzR', { r: 1000, n: 0 });
  const prog = ls.get('puz', {});
  const solvedAll = Object.values(prog).filter(p => p.done), firstRate = solvedAll.length >= 10 ? solvedAll.filter(p => p.first).length / solvedAll.length : null;
  const W = whenData();
  const lastLoss = S.games.find(g => g.tclass === 'rapid' && g.res === 'loss' && S.analyses[g.id]);
  // الأهداف تتعدل حسب مستواك
  const T = [
    { t: 'العب مباريات رابيد', v: cur.n, n: 10, href: null, sub: 'رابيد بس (١٠ دقايق وفوق). البليتز والبوليت ما يطورون نفس الشي.' },
    { t: 'تدريب الافتتاح', v: srsDays, n: due > 25 ? 6 : 5, unit: 'أيام', href: '#openings', sub: due ? `عليك ${due} بطاقة اليوم.` : 'خلصت بطاقات اليوم.' },
    { t: 'دورات وودبيكر', v: cycles, n: 3, href: '#puzzles', mode: 'wood', sub: 'نفس الـ٢٠ لغز، كل دورة أسرع.' },
    { t: 'ألغاز من مبارياتك', v: sum('puz'), n: firstRate != null && firstRate < 0.5 ? 40 : 30, href: '#puzzles', mode: 'rated', sub: `تقييمك ${R.r}${firstRate != null ? ` · تحل ${Math.round(firstRate * 100)}% من أول مرة` : ''}.` },
    { t: 'لحظات حاسمة جرّبتها', v: sum('km'), n: 10, href: lastLoss ? '#review' : null, gid: lastLoss?.id, sub: lastLoss ? `ابدأ من آخر خسارة: ضد ${lastLoss.opp}.` : '' },
    { t: 'مباريات ضد البوت', v: sum('bot'), n: 2, href: '#bot', sub: 'اختار «افتتاحيات تتعبني» أو «حوّل الفوز».' },
  ];
  const doneN = T.filter(x => x.v >= x.n).length;
  // تركيز الأسبوع من «متى تغلط؟»
  const FOCUS = {
    move: t => `في النقلات ${t.b.label} أخطاءك أكثر شي. قبل كل نقلة هناك اسأل نفسك: وش يهاجم الخصم؟ وش القطعة اللي ما عليها حماية؟`,
    hour: t => `${t.text} حاول تلعب الرابيد في أحسن أوقاتك، وخل ${t.b.label} للألغاز.`,
    clock: t => `${t.text} وزّع وقتك: لا تصرف أكثر من نص الوقت قبل النقلة ٢٠.`,
    sess: t => `${t.text} وقف بعد مباراتين ورا بعض، خصوصاً بعد خسارة.`,
  };
  const focus = W.tips.slice(0, 2).map(t => FOCUS[t.k](t));
  return `<section class="card sec weekplan">
    <div class="spread"><h2 style="margin:0">خطة هالأسبوع <span class="small mute">${fmtDate(start)} – ${fmtDate(end - 1)}</span></h2><span class="big">${doneN}<small>/${T.length}</small></span></div>
    <p class="small mute" style="margin:4px 0 14px">تنبني وتتحدث بروحها من مبارياتك وتدريبك. ما تحتاج تعلّم شي.</p>
    <div class="grid g2" style="gap:10px">${T.map((x, i) => `<a class="wtask${x.v >= x.n ? ' done' : ''}" ${x.href ? `href="${x.href}"` : ''} data-i="${i}">
      <span class="wt"><b>${esc(x.t)}</b><span class="num">${Math.min(x.v, x.n)}/${x.n}${x.unit ? ' ' + x.unit : ''}</span></span>
      <span class="meter"><i style="width:${pct(Math.min(x.v, x.n), x.n)}%"></i></span>
      <span class="small mute">${esc(x.sub || '')}</span></a>`).join('')}</div>
    ${focus.length ? `<h3 style="margin:18px 0 6px">ركّز هالأسبوع على</h3><ul class="sw weak">${focus.map(f => `<li><span>${esc(f)}</span></li>`).join('')}</ul>` : ''}
    <h3 style="margin:18px 0 8px">هالأسبوع مقارنة بالأسبوع اللي طاف</h3>
    <div class="wcmp">
      ${[['مباريات رابيد', cur.n, last.n, x => fmt(x), ''], ['نتيجتك', cur.sc, last.sc, x => fmt(x), '%'], ['دقتك', cur.acc, last.acc, fmt1, ''], ['تقييمك', cur.elo, last.elo, x => fmt(x), '']].map(([l, a, b, f, suf]) => `<div><span class="small mute">${l}</span><b>${a == null ? '—' : f(a) + suf}</b><span class="small">${b == null ? 'الأسبوع اللي طاف: —' : `الأسبوع اللي طاف: ${f(b)}${suf}`}${a != null && b != null && a !== b ? ` <bdi dir="ltr" class="${a > b ? 'win' : 'loss'}">${a > b ? '+' : ''}${f(a - b)}</bdi>` : ''}</span></div>`).join('')}
    </div>
  </section>`;
}
function bindWeekCard(v) {
  $$('.wtask[data-i]', v).forEach(a => (a.onclick = e => {
    const i = +a.dataset.i;
    if (i === 2) ls.set('puzMode', 'wood'); if (i === 3) ls.set('puzMode', 'rated');
    if (i === 4) { const g = S.games.find(g => g.tclass === 'rapid' && g.res === 'loss' && S.analyses[g.id]); if (g) { e.preventDefault(); openGame(g.id); } }
  }));
}

function myPlan(v) {
  const P = S.myPlan;
  const rapidGames = S.games.filter(g => g.tclass === 'rapid');
  const getAn = id => { const a = S.analyses[id]; if (!a) return null; if (!a.lite) lite(id); return a; };
  const lessons = openingLessons(rapidGames, getAn).filter(l => l.top.n >= 2);
  const lessonsSrc = rapidGames.filter(g => S.analyses[g.id]).length;
  const rep = repertoire(rapidGames);
  const [y, m, d] = P.start.split('-').map(Number);
  const since = P.startAt ? Date.parse(P.startAt) : new Date(y, m - 1, d).getTime();
  const week = Math.max(1, Math.min(P.weeks, Math.floor((Date.now() - since) / 6048e5) + 1));
  const started = Date.now() >= since;
  const key = 'myplan:' + P.id, done = ls.get(key, {});
  const total = P.plan.reduce((s, w) => s + w.tasks.length, 0), ticked = Object.values(done).filter(Boolean).length;
  const newGames = S.games.filter(g => g.end >= since).length;
  const show = (t, x) => {
    if (x == null) return t.byClaude ? '<span class="mute small">أحسبه عند التحديث</span>' : '<span class="mute">—</span>';
    const val = typeof x === 'object' ? x.v : x;
    const ok = t.better === 'up' ? val >= t.target : val <= t.target;
    return `<b class="${ok ? 'win' : ''}">${t.dec ? fmt1(val) : fmt(val)}${t.unit || ''}</b>${typeof x === 'object' && x.n ? ` <span class="mute small">(${x.n})</span>` : ''}`;
  };
  v.innerHTML = `
  <h1>خطة التطوير</h1>
  ${weekCard()}
  <section class="hero" style="grid-template-columns:minmax(0,1fr)">
    <div>
      <p class="mute">${esc(P.title)} · ${P.weeks} أسابيع من ${esc(P.start)}</p>
      <h1 style="font-size:clamp(26px,3.4vw,38px)">${esc(P.goal)}</h1>
      <div class="row" style="margin-top:14px;gap:8px">${P.plan.map(w => `<span class="tag" style="${w.w === week && started ? 'background:#81b64c;color:#fff;border-color:#81b64c' : 'background:#ffffff14;color:#ecebe8;border-color:#ffffff22'}">الأسبوع ${w.w}: ${nota(w.focus)}</span>`).join('')}</div>
      <div class="meter" style="margin-top:16px;background:#ffffff22;max-width:520px"><i style="width:${pct(ticked, total)}%"></i></div>
      <p class="small mute" style="margin-top:6px">${ticked} من ${total} مهمة خلصت</p>
    </div>
  </section>

  <section class="sec grid g2">
    <div class="card"><h2>ليش هذي الخطة</h2><ul class="sw weak">${P.why.map(t => `<li><span style="color:var(--ink)">${nota(t)}</span></li>`).join('')}</ul></div>
    <div class="card"><h2>روتينك اليومي</h2><ul class="sw">${P.routine.map(t => `<li><b>${nota(t)}</b></li>`).join('')}</ul>
      <h2 style="margin-top:20px">قواعدك قبل كل نقلة</h2><ol style="padding-inline-start:20px;margin:0">${P.rules.map(t => `<li style="padding:4px 0">${nota(t)}</li>`).join('')}</ol></div>
  </section>

  <section class="sec"><h2>الأسابيع</h2><div class="week">${P.plan.map(w => `<div class="day" style="${w.w === week && started ? 'border:2px solid #81b64c' : ''}"><h3>الأسبوع ${w.w}${w.w === week && started ? '<span class="tag" style="background:#81b64c;color:#fff;border-color:#81b64c">الحين</span>' : ''}</h3><p class="small mute" style="margin:0 0 6px">${nota(w.focus)}</p>${w.tasks.map((t, j) => `<label><input type="checkbox" data-k="${w.w}-${j}" ${done[`${w.w}-${j}`] ? 'checked' : ''}><span>${nota(t)}</span></label>`).join('')}</div>`).join('')}</div></section>

  <section class="sec"><div class="spread"><h2>النقلات اللي لازم تعرفها</h2><span class="small mute">من ${lessonsSrc} مباراة رابيد محللة</span></div>
    <p class="mute">مواقف وصلتها أكثر من مرة في أول ١٢ نقلة، ولعبت فيها نقلة أضعف من الأفضل. السهم الأحمر نقلتك المعتادة، والأخضر أفضل نقلة.</p>
    <div class="grid lessons" id="lessons">${lessons.slice(0, 9).map((l, i) => lessonCard(l, i)).join('') || '<p class="mute">ما في مواقف كافية للحين.</p>'}</div>
    ${lessons.length > 9 ? `<button type="button" class="ghost" id="moreLessons" style="margin-top:12px">عرض ${Math.min(9, lessons.length - 9)} مواقف ثانية</button>` : ''}
  </section>

  <section class="sec grid g2">
    <div class="card"><h2>ريبيرتوارك بالأبيض (رابيد)</h2>${rep.w.length ? bars(rep.w.filter(x => x.n >= 3).slice(0, 5).map(x => ({ label: `<bdi dir="ltr">${esc(x.k)}</bdi> <span class="mute small">(${x.n})</span>`, value: x.s, text: fmt(x.s) + '%' }))) : ''}</div>
    <div class="card"><h2>ردودك بالأسود (رابيد)</h2>${rep.b.length ? bars(rep.b.filter(x => x.n >= 3).slice(0, 5).map(x => ({ label: `<bdi dir="ltr">${esc(x.k)}</bdi> <span class="mute small">(${x.n})</span>`, value: x.s, text: fmt(x.s) + '%' }))) : ''}</div>
  </section>

  <section class="sec card"><h2>الأهداف</h2>
    <p class="small mute">«الحين» محسوب من مبارياتك بعد ${esc(P.start)}${newGames ? ` (${newGames} مباراة)` : ''}. لما تبي تحديث، قول لـ Claude «حدّث بياناتي».</p>
    <table class="stack"><thead><tr><th>الهدف</th><th class="num">قبل الخطة</th><th class="num">المطلوب</th><th class="num">الحين</th></tr></thead>
    <tbody>${P.targets.map(t => `<tr><td>${nota(t.label)}</td><td class="num">${t.base == null ? '—' : esc(t.base) + (t.unit || '')}</td><td class="num">${esc(t.target)}${t.unit || ''}</td><td class="num">${show(t, planMetric(t.k, since))}</td></tr>`).join('')}</tbody></table>
  </section>

  <section class="sec card"><h2>افتتاحياتك</h2>
    <div class="grid g3">${P.repertoire.map(r => `<div><span class="tag">${nota(r.side)}</span><p style="margin:8px 0 4px;font-weight:700">${nota(r.line)}</p><p class="small mute">${nota(r.note)}</p></div>`).join('')}</div>
    <p style="margin-top:12px"><a href="#analysis">جرّبها في التحليل الحر</a></p>
  </section>
  <p class="small mute sec"><a href="#plan-auto">الخطة التلقائية</a> (تتولد من نقاط ضعفك بدون تعديل مني)</p>`;
  $$('.day input', v).forEach(c => (c.onchange = () => { done[c.dataset.k] = c.checked; ls.set(key, done); if (c.checked) play('correct'); route(); }));
  let shown = 0;
  const drawLessons = (from, to) => {
    for (let i = from; i < Math.min(to, lessons.length); i++) {
      const l = lessons[i], el = $('#lb' + i); if (!el) continue;
      const b = new Board(el, { ...S.prefs, icons: false }); b.flip(l.color === 'w' ? 'white' : 'black');
      b.show(l.fen, { interactive: false, arrows: [{ orig: l.top.uci.slice(0, 2), dest: l.top.uci.slice(2, 4), brush: 'red' }, { orig: l.bestUci.slice(0, 2), dest: l.bestUci.slice(2, 4), brush: 'green' }] });
      b.setEvalBar(null, true);
    }
    shown = to;
  };
  drawLessons(0, 9);
  $('#lessons').onclick = e => { const b = e.target.closest('[data-train]'); if (!b) return; const l = lessons[+b.dataset.train]; S.pendingAnalysis = { line: l.line, color: l.color }; go('analysis'); };
  $('#moreLessons') && ($('#moreLessons').onclick = e => {
    const add = lessons.slice(shown, shown + 9).map((l, j) => lessonCard(l, shown + j)).join('');
    $('#lessons').insertAdjacentHTML('beforeend', add); drawLessons(shown, shown + 9);
    if (shown >= lessons.length) e.target.remove(); else e.target.textContent = `عرض ${Math.min(9, lessons.length - shown)} مواقف ثانية`;
  });
}

function autoPlan(v) {
  const I = insights();
  const tcs = Object.keys(I.byClass).filter(k => k !== 'daily');
  const cfg = ls.get('plancfg', {});
  const tclass = tcs.includes(cfg.tclass) ? cfg.tclass : tcs.sort((a, b) => I.byClass[b].n - I.byClass[a].n)[0];
  const cur = I.byClass[tclass]?.last || 800;
  const target = cfg.target || Math.ceil((cur + 200) / 100) * 100;
  const P = buildPlan(I, target, tclass);
  const wk = weekKey(), done = ls.get('plan:' + wk, {});
  const snaps = ls.get('snaps', []);
  const total = P.week.reduce((s, d) => s + d.items.length, 0), ticked = Object.values(done).filter(Boolean).length;
  v.innerHTML = `
  <h1>خطة التطوير</h1>
  ${weekCard()}
  <div class="card grid g2" style="align-items:center">
    <div>
      <div class="row">
        <label for="ptc">النوع</label><select id="ptc">${tcs.map(t => `<option value="${t}" ${t === tclass ? 'selected' : ''}>${TCLASS[t]}</option>`).join('')}</select>
        <label for="ptg">هدفك</label><input id="ptg" type="number" min="100" max="3200" step="50" value="${target}" style="width:110px">
      </div>
      <p style="margin-top:14px;font-size:18px">تقييمك الحين <b>${fmt(P.cur)}</b>${P.gap > 0 ? `، باقي لك <b>${P.gap}</b> نقطة. مع تمرين منتظم (ساعة يومياً تقريباً) غالباً تاخذ <b>${P.months[0]}–${P.months[1]} شهور</b>.` : P.gap != null ? '. وصلت هدفك، ارفعه!' : ''}</p>
      <p class="small mute">التقدير تقريبي جداً: يعتمد على وقتك والتزامك.</p>
    </div>
    <div><h3>تركيزك هالأسبوع</h3><div class="row">${P.focus.map(a => `<span class="tag" style="font-size:15px">${AREA[a]}</span>`).join('')}</div>
      <p class="small mute" style="margin-top:10px">مختارة من أهم نقاط ضعفك. تتغير تلقائياً كل ما تحدثت بياناتك.</p>
      <div class="meter" style="margin-top:12px"><i style="width:${pct(ticked, total)}%"></i></div><p class="small mute">${ticked} من ${total} مهمة هالأسبوع</p></div>
  </div>
  <section class="sec"><h2>برنامج الأسبوع</h2><div class="week">${P.week.map((d, i) => `<div class="day"><h3>${d.day}<span class="tag">${AREA[d.area]}</span></h3>${d.items.map((t, j) => `<label><input type="checkbox" data-k="${i}-${j}" ${done[`${i}-${j}`] ? 'checked' : ''}><span>${esc(t)}</span></label>`).join('')}</div>`).join('')}</div></section>
  <section class="sec card"><div class="spread"><h2>سجل تقدمك</h2><button type="button" class="ghost sm" id="snap">سجّل وضعي اليوم</button></div>
    ${snaps.length ? `<table><thead><tr><th>التاريخ</th><th class="num">تقييم ${TCLASS[tclass]}</th><th class="num">الدقة</th><th class="num">أخطاء فادحة/مباراة</th></tr></thead><tbody>${snaps.slice(-12).reverse().map(s => `<tr><td>${esc(s.date)}</td><td class="num">${fmt(s.r?.[tclass])}</td><td class="num">${fmt1(s.acc)}</td><td class="num">${fmt1(s.bpg)}</td></tr>`).join('')}</tbody></table>` : '<p class="mute">سجّل وضعك كل أسبوع عشان تشوف الفرق مع الوقت.</p>'}
  </section>`;
  $('#ptc').onchange = e => { ls.set('plancfg', { ...cfg, tclass: e.target.value, target: null }); route(); };
  $('#ptg').onchange = e => { ls.set('plancfg', { ...cfg, tclass, target: +e.target.value }); route(); };
  $$('.day input', v).forEach(c => (c.onchange = () => { done[c.dataset.k] = c.checked; ls.set('plan:' + wk, done); if (c.checked) play('correct'); }));
  $('#snap').onclick = () => {
    const d = new Date(); const date = fmtDate(d.getTime());
    const s = { date, r: Object.fromEntries(Object.entries(I.byClass).map(([k, o]) => [k, o.last])), acc: I.engine?.acc ?? null, bpg: I.engine?.blunderPerGame ?? null };
    ls.set('snaps', [...snaps.filter(x => x.date !== date), s]); toast('تم التسجيل'); route();
  };
}

// ———————————————————— تحليل حر ————————————————————
function analysis(v) {
  v.innerHTML = `
  <div class="review">
    <div class="boardcol"><div class="boardwrap" id="ab"></div><div class="nav" id="anav">${navButtons()}</div></div>
    <div class="side">
      <div class="card"><h1 class="ptitle">تحليل حر</h1><p class="mute small">حرك القطع بنفسك للطرفين، والمحرك يقيّم الموقف مباشرة. الأسهم في الكيبورد تمشي بين النقلات.</p></div>
      <div class="lines" id="alines"></div>
      <div class="moves" id="amv" style="min-height:60px"></div>
      <div class="row btnrow"><button type="button" class="ghost" id="areset">من البداية</button><button type="button" class="ghost" id="acopy">انسخ FEN</button><button type="button" class="ghost" id="aeng">المحرك: شغّال</button></div>
      <div class="card"><label for="afen">الصق FEN أو PGN</label><textarea id="afen" style="min-height:70px" placeholder="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"></textarea><button type="button" class="ghost sm" id="aload" style="margin-top:8px">حمّل</button></div>
    </div>
  </div>`;
  let base = new Chess().fen(), line = [], cur = 0, engOn = true;
  const pend = S.pendingAnalysis; S.pendingAnalysis = null;
  if (pend) { line = [...pend.line]; cur = line.length; }
  const board = new Board($('#ab'), S.prefs, { onUserMove: m => {
    if (line[cur] === m.san) cur++; else { line = line.slice(0, cur); line.push(m.san); cur++; }
    refresh(false);
  } });
  if (pend?.color === 'b') board.flip('black');
  const posAt = n => { const c = new Chess(base); for (let i = 0; i < n; i++) c.move(line[i]); return c; };
  const startPly = () => { const c = new Chess(base); return (c.moveNumber() - 1) * 2 + (c.turn() === 'b' ? 1 : 0); };
  let game = posAt(cur);
  function refresh(sound) {
    game = posAt(cur);
    const last = game.history({ verbose: true }).at(-1);
    board.show(game.fen(), { lastMove: last ? [last.from, last.to] : undefined });
    if (sound && last) moveSound(last, game);
    const sp = startPly();
    let h = '';
    line.forEach((s, i) => { const ply = sp + i; if (ply % 2 === 0) h += `<span class="n">${ply / 2 + 1}.</span>`; else if (i === 0) h += `<span class="n">${(ply + 1) / 2}.</span><span class="dots">…</span>`; h += `<button type="button" data-i="${i + 1}" ${i + 1 === cur ? 'aria-current="true"' : ''}>${esc(s)}</button>`; });
    const mv = $('#amv'); mv.innerHTML = h;
    const b = mv.querySelector('[aria-current]'); mv.scrollTop = b ? b.offsetTop - mv.clientHeight / 2 : 0;
    evalNow();
  }
  function evalNow() {
    const eng = getLive(); eng.stop();
    $('#aeng').textContent = engOn ? 'المحرك: شغّال' : 'المحرك: متوقف';
    if (!engOn) { $('#alines').innerHTML = '<div class="mute">المحرك متوقف</div>'; board.setEvalBar(null, true); return; }
    const fen = game.fen();
    eng.analyze(fen, { depth: 20, multipv: 3, onInfo: lines => {
      const box = $('#alines'); if (game.fen() !== fen || !box) { if (!box) eng.stop(); return; }
      board.setEvalBar(lines[0]);
      box.innerHTML = lines.map(l => `<div><span class="ev">${evalText(l)}</span><span>${esc(pvToSan(fen, l.pv, 7).join(' '))}</span><span class="mute">d${l.depth}</span></div>`).join('');
    } }).then(r => { if ($('#alines') && game.fen() === fen && r.lines[0]?.pv?.length === 0) { board.setEvalBar(r.lines[0]); $('#alines').innerHTML = `<div>${evalText(r.lines[0])}</div>`; } });
  }
  function nav(k) {
    if (k === 'flip') { board.flip(); return refresh(false); }
    const n = k === 'first' ? 0 : k === 'prev' ? cur - 1 : k === 'next' ? cur + 1 : line.length;
    if (n < 0 || n > line.length || n === cur) return;
    if (k === 'first' || k === 'last') board._shown = false;
    cur = n; refresh(k === 'next');
  }
  $('#anav').onclick = e => { const k = e.target.closest('button')?.dataset.k; if (k) nav(k); };
  $('#amv').onclick = e => { const i = e.target.closest('button')?.dataset.i; if (i) { cur = +i; refresh(false); } };
  bindNavKeys(nav);
  $('#areset').onclick = () => { base = new Chess().fen(); line = []; cur = 0; board._shown = false; refresh(false); };
  $('#acopy').onclick = () => navigator.clipboard?.writeText(game.fen()).then(() => toast('انسخ FEN'), () => toast(game.fen(), 6000));
  $('#aeng').onclick = () => { engOn = !engOn; evalNow(); };
  $('#aload').onclick = () => {
    const t = $('#afen').value.trim(); if (!t) return;
    try {
      const c = new Chess();
      if (t.includes('/') && !t.includes('[') && !/\d\./.test(t)) { c.load(t); base = c.fen(); line = []; cur = 0; }
      else { c.loadPgn(t); base = new Chess().fen(); line = c.history(); cur = line.length; }
      board._shown = false; refresh(false);
    } catch { toast('الصيغة غير صحيحة'); }
  };
  refresh(false);
}

// ———————————————————— التضبيطات ————————————————————
function prefs(v) {
  const P = S.prefs;
  const toggle = (k, lab) => `<div class="field"><label for="p_${k}">${lab}</label><input type="checkbox" class="switch" id="p_${k}" data-k="${k}" ${P[k] ? 'checked' : ''}></div>`;
  const select = (k, lab, opts) => `<div class="field"><label for="p_${k}">${lab}</label><select id="p_${k}" data-k="${k}">${opts.map(([val, t]) => `<option value="${val}" ${String(P[k]) === String(val) ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`;
  v.innerHTML = `
  <h1>التضبيطات</h1>
  <div class="prefs">
    <div class="card">
      <h2>الشكل</h2>
      <div class="field"><label>وضع الموقع</label><div class="filters" id="uiMode" style="margin:0">${[['dark', 'داكن'], ['light', 'فاتح']].map(([k, t]) => `<button type="button" class="chip" data-u="${k}" aria-pressed="${P.ui === k}">${t}</button>`).join('')}</div></div>
      <h2 style="margin-top:24px">اللوحة</h2>
      <div class="swatches" id="sw">${Object.entries(THEMES).map(([k, t]) => `<button type="button" class="swatch" data-t="${k}" aria-pressed="${P.theme === k}" title="${t.ar}" aria-label="${t.ar}"><i style="background:${t.light}"></i><i style="background:${t.dark}"></i><i style="background:${t.dark}"></i><i style="background:${t.light}"></i></button>`).join('')}</div>
      ${select('anim', 'سرعة حركة القطع', [[0, 'بدون'], [120, 'سريعة'], [200, 'عادية'], [320, 'بطيئة']])}
      ${toggle('coords', 'إظهار الإحداثيات')}
      ${toggle('legal', 'إظهار النقلات الممكنة')}
      ${toggle('icons', 'أيقونات تصنيف النقلات')}
      ${toggle('arrows', 'أسهم أفضل نقلة')}
      ${toggle('evalbar', 'شريط التقييم')}
      ${toggle('autoflip', 'اقلب اللوحة تلقائياً لما ألعب بالأسود')}
      <h2 style="margin-top:24px">الصوت</h2>
      ${toggle('sound', 'الأصوات')}
      <div class="field"><label for="p_vol">مستوى الصوت</label><input type="range" id="p_vol" min="0" max="1" step="0.05" value="${P.vol}" style="width:160px"></div>
      <p class="small mute" style="margin:10px 0 4px">جرّب الأصوات:</p>
      <div class="row">${[...Object.entries(SOUND_KINDS), ['mate', 'كش مات']].map(([k, t]) => `<button type="button" class="ghost sm" data-snd="${k}">${t}</button>`).join('')}</div>
      <details style="margin-top:14px"><summary style="cursor:pointer;font-weight:700">أصوات من جهازك</summary>
        <p class="small mute">إذا عندك ملفات صوت تحبها (mp3 أو wav أو ogg)، ارفعها هني وتشتغل بدل الأصوات الأساسية. تنحفظ في متصفحك بس.</p>
        <div class="sndup">${Object.entries(SOUND_KINDS).map(([k, t]) => `<div class="field"><label>${t}</label><span><input type="file" accept="audio/*" data-up="${k}" hidden><button type="button" class="ghost sm" data-pick="${k}">${hasCustom(k) ? 'غيّر الملف' : 'ارفع ملف'}</button>${hasCustom(k) ? `<button type="button" class="ghost sm" data-clr="${k}">رجّع الأساسي</button>` : ''}</span></div>`).join('')}</div>
      </details>
      <h2 style="margin-top:24px">التحديث من chess.com</h2>
      <p class="small mute">إذا لعبت مباراة وما طلعت، اضغط «جرّب الحين» وصوّر لي اللي يطلع تحت.</p>
      <div class="row"><button type="button" class="ghost sm" id="diagGo">جرّب الحين</button><button type="button" class="ghost sm" id="diagCopy">انسخ</button></div>
      <pre class="diag" id="diag"></pre>
      <h2 style="margin-top:24px">المحرك</h2>
      ${select('depth', 'عمق التحليل', [[10, '10 (سريع)'], [12, '12'], [14, '14 (موصى به)'], [16, '16'], [18, '18 (بطيء وأدق)']])}
      ${select('lines', 'عدد خطوط المحرك', [[1, '1'], [2, '2'], [3, '3']])}
      <p class="small mute">Stockfish 19 (النسخة الخفيفة) يشتغل داخل متصفحك.</p>
    </div>
    <div><div class="card" style="position:sticky;top:80px"><h3>معاينة</h3><div class="boardwrap" id="pv"></div><p class="small mute" style="margin-top:8px">جرّب تحرك القطع.</p></div></div>
  </div>`;
  const b = new Board($('#pv'), P, { onUserMove: () => {} });
  b.show('r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 1 5', { icon: { sq: 'c5', cls: 'best' }, arrows: P.arrows ? [{ orig: 'e1', dest: 'g1', brush: 'green' }] : [], lastMove: ['f8', 'c5'] });
  b.setEvalBar({ cp: 35 });
  const save = () => { ls.set('prefs', P); soundPrefs(P); b.updatePrefs(P); };
  $$('#sw .swatch').forEach(s => (s.onclick = () => { P.theme = s.dataset.t; applyTheme(P.theme); $$('#sw .swatch').forEach(x => x.setAttribute('aria-pressed', x === s)); save(); }));
  $$('#uiMode .chip').forEach(c => (c.onclick = () => { P.ui = c.dataset.u; document.documentElement.dataset.theme = P.ui; $$('#uiMode .chip').forEach(x => x.setAttribute('aria-pressed', x === c)); save(); }));
  $$('input.switch', v).forEach(c => (c.onchange = () => { P[c.dataset.k] = c.checked; save(); }));
  $$('select[data-k]', v).forEach(s => (s.onchange = () => { P[s.dataset.k] = +s.value; save(); }));
  $('#p_vol').oninput = e => { P.vol = +e.target.value; save(); };
  $('#p_vol').onchange = () => play('move');
  $$('[data-snd]', v).forEach(bn => (bn.onclick = () => play(bn.dataset.snd)));
  $$('[data-pick]', v).forEach(bn => (bn.onclick = () => $(`[data-up="${bn.dataset.pick}"]`).click()));
  $$('[data-up]', v).forEach(inp => (inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    if (f.size > 2e6) return toast('الملف كبير. اختار ملف أصغر من ٢ ميجا.');
    const buf = await f.arrayBuffer();
    try { await setCustomSound(inp.dataset.up, buf); } catch { return toast('ما قدرت أشغّل هالملف. جرّب mp3 أو wav.'); }
    await idb.set('snd:' + inp.dataset.up, buf); play(inp.dataset.up); route();
  }));
  $$('[data-clr]', v).forEach(bn => (bn.onclick = async () => { await setCustomSound(bn.dataset.clr, null); await idb.set('snd:' + bn.dataset.clr, null); route(); }));
  const diag = () => {
    const last = S.games[0];
    $('#diag').textContent = [
      `نسخة الموقع: ${APP_VER}`,
      `الحساب: ${S.user || '—'}${S.demo ? ' (تجريبي)' : ''} · الاتصال بـ chess.com: ${S.apiOk ? 'شغال' : S.apiOk === false ? 'ما يرد' : 'ما انفحص'}`,
      `آخر مباراة عندي: ${last ? `${new Date(last.end).toLocaleString('en-GB')} ضد ${last.opp} (${last.tclass})` : '—'}`,
      `آخر تحديث: ${S.lastSync ? new Date(S.lastSync).toLocaleTimeString('en-GB') : 'ما صار'}`,
      '— الطلبات —',
      ...SYNC_LOG.slice(-12).map(x => `${new Date(x.t).toLocaleTimeString('en-GB')}  ${x.url}  →  ${x.what}`),
    ].join('\n');
  };
  diag();
  $('#diagGo').onclick = async () => { $('#diag').textContent = 'أحدّث…'; S.apiOk = null; await syncNow(false); diag(); };
  $('#diagCopy').onclick = () => { navigator.clipboard?.writeText($('#diag').textContent).then(() => toast('انتسخ')); };
}

// ———————————————————— ربط الحساب ————————————————————
function account(v) {
  const now = new Date();
  const months = Array.from({ length: 24 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); return [d.getFullYear(), d.getMonth() + 1]; });
  v.innerHTML = `
  <h1>ربط حسابك في chess.com</h1>
  <div class="grid g2">
    <div class="card">
      <h2>١. اسم المستخدم</h2>
      <p class="mute">يكفي اسم المستخدم. ما نحتاج كلمة السر: بياناتك في chess.com عامة لأي أحد يعرف اسمك.</p>
      <form id="uform" class="row"><input id="uname" autocomplete="off" placeholder="مثلاً: my_username" value="${esc(S.demo ? '' : S.user)}" style="flex:1;direction:ltr"><button type="submit">اربط وجيب مبارياتي</button></form>
      <p id="ustat" class="small" style="margin-top:12px"></p>
      <div class="meter" id="umeter" hidden><i></i></div>
    </div>
    <div class="card">
      <h2>٢. أو ارفع ملفات PGN</h2>
      <p class="mute">إذا الاتصال المباشر ما اشتغل: افتح روابط الأشهر تحت (كل رابط ينزّل مبارياتك في ذاك الشهر)، وبعدها اسحب الملفات هنا.</p>
      <div class="drop" id="drop"><p>اسحب ملفات .pgn هنا</p><input type="file" id="files" accept=".pgn,text/plain" multiple></div>
      <details style="margin-top:12px"><summary style="cursor:pointer">أو الصق نص PGN</summary><textarea id="paste"></textarea><button type="button" class="ghost sm" id="pasteGo" style="margin-top:8px">استورد</button></details>
    </div>
  </div>
  <section class="sec card"><h2>روابط تنزيل مبارياتك شهر بشهر</h2><p class="mute small" id="mhint">اكتب اسم المستخدم فوق عشان تطلع الروابط.</p><div class="months" id="months"></div></section>
  <section class="sec card"><h2>بياناتك</h2>
    <p class="mute">كل شي محفوظ في متصفحك هذا بس. ${S.demo ? 'الحين تشوف بيانات تجريبية.' : `عندك ${S.games.length} مباراة و${Object.keys(S.analyses).length} تحليل.`}</p>
    <div class="row"><button type="button" class="ghost" id="refresh" ${S.demo ? 'disabled' : ''}>حدّث مبارياتي</button><button type="button" class="ghost" id="wipe">امسح بياناتي من هذا المتصفح</button></div>
    <div id="wipeAsk" hidden style="margin-top:12px"><p><b>متأكد؟</b> بتنمسح المباريات والتحليلات المحفوظة هنا.</p><div class="row"><button type="button" id="wipeYes" style="background:var(--bad);box-shadow:none">إيه، امسح</button><button type="button" class="ghost" id="wipeNo">لا</button></div></div>
  </section>`;
  const monthsLinks = u => {
    $('#months').innerHTML = u ? months.map(([y, m]) => `<a href="${esc(monthPgnUrl(u, y, m))}" target="_blank" rel="noopener">${y}/${String(m).padStart(2, '0')}</a>`).join('') : '';
    $('#mhint').textContent = u ? 'كل رابط يفتح أو ينزّل ملف PGN لذاك الشهر. الأشهر اللي ما لعبت فيها بتكون فاضية.' : 'اكتب اسم المستخدم فوق عشان تطلع الروابط.';
  };
  monthsLinks($('#uname').value.trim());
  $('#uname').oninput = e => monthsLinks(e.target.value.trim());
  const stat = (t, cls = '') => { $('#ustat').className = 'small ' + cls; $('#ustat').textContent = t; };

  async function connect(u) {
    stat('أتأكد من الاتصال بـ chess.com…');
    if (!(await canReachApi(u))) {
      stat('هذي الصفحة ما تقدر تتصل بـ chess.com مباشرة (المتصفح يمنعها). استعمل الطريقة الثانية: نزّل ملفات الأشهر من الروابط تحت وارفعها.', 'loss');
      setUser(u, false); monthsLinks(u); return;
    }
    try {
      const { profile, stats } = await fetchProfile(u);
      setUser(profile.username || u, true);
      const st = {}; for (const k of ['bullet', 'blitz', 'rapid', 'daily']) { const x = stats?.['chess_' + k]?.last?.rating; if (x) st[k] = x; }
      S.stats = st; idb.set('stats:' + S.user.toLowerCase(), st);
      const cache = (await idb.get('months:' + S.user.toLowerCase())) || {};
      $('#umeter').hidden = false;
      const res = await fetchAllGames(S.user, cache, (i, n, m) => { stat(`أجيب مبارياتك… ${m || ''} (${i}/${n})`); $('#umeter i').style.width = pct(i, n) + '%'; });
      await idb.set('months:' + S.user.toLowerCase(), res);
      mergeGames(Object.values(res).flatMap(x => x.games));
      await saveGames();
      stat(`تم! ${S.games.length} مباراة.`, 'win'); toast(`تم جلب ${S.games.length} مباراة`);
      setTimeout(() => go('home'), 800);
    } catch (e) {
      stat(e.status === 404 ? 'ما لقيت هذا الاسم في chess.com.' : 'صار خطأ في الاتصال. جرّب مرة ثانية أو ارفع الملفات.', 'loss');
    }
  }
  function setUser(u, clear) {
    if (S.demo || (S.user && S.user.toLowerCase() !== u.toLowerCase())) { S.games = []; S.analyses = {}; S.reviews = {}; dirty(); }
    S.demo = false; S.user = u; ls.set('user', u); updateChrome();
  }
  $('#uform').onsubmit = e => { e.preventDefault(); const u = $('#uname').value.trim(); if (u) connect(u); };
  $('#refresh').onclick = () => S.user && connect(S.user);

  async function importText(text) {
    let u = $('#uname').value.trim() || guessUser(text);
    if (!u) { stat('اكتب اسم المستخدم أول.', 'loss'); return; }
    let list = importPgnText(text, u);
    if (!list.length) { const gu = guessUser(text); if (gu && gu.toLowerCase() !== u.toLowerCase()) { u = gu; list = importPgnText(text, u); } }
    if (!list.length) { stat(`ما لقيت مباريات لـ ${u} في الملف.`, 'loss'); return; }
    $('#uname').value = u;
    setUser(u);
    mergeGames(list); await saveGames();
    stat(`تمت إضافة ${list.length} مباراة. المجموع ${S.games.length}.`, 'win'); toast(`أضفت ${list.length} مباراة`);
  }
  const readFiles = async files => { let t = ''; for (const f of files) t += '\n\n' + (await f.text()); importText(t); };
  $('#files').onchange = e => readFiles(e.target.files);
  const drop = $('#drop');
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); readFiles(e.dataTransfer.files); };
  $('#pasteGo').onclick = () => importText($('#paste').value);
  $('#wipe').onclick = () => ($('#wipeAsk').hidden = false);
  $('#wipeNo').onclick = () => ($('#wipeAsk').hidden = true);
  $('#wipeYes').onclick = async () => { await idb.clear(); ['user', 'current', 'puz', 'snaps'].forEach(k => ls.set(k, null)); location.hash = 'home'; location.reload(); };
}

boot();
