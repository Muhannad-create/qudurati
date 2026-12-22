// «تعلّم»: دروس على قدّك، تمارين النهايات، سباق الألغاز، ورؤية اللوحة. كلها على مستواك ومن مبارياتك
import { Chess } from '../vendor/chess.js';
import { $, $$, esc, ls, pct, toast, logAct } from './util.js';
import { Board, classIcon } from './board.js';
import { play, moveSound } from './sound.js';
import { CLASSES, moverPct, pvToSan } from './review.js';
import { puzzleList, THEMES, navButtons, bindNavKeys } from './train.js';

let X = null;
export const initLearn = ctx => { X = ctx; };
const NOTA = /((?:\.{3})?[A-Za-z0-9][A-Za-z0-9.+#=\-'’]*(?:\s+(?:\.{3})?[A-Za-z0-9][A-Za-z0-9.+#=\-'’]*)*)/;
const nota = t => String(t ?? '').split(NOTA).map((x, i) => (i % 2 ? `<bdi dir="ltr">${esc(x)}</bdi>` : esc(x))).join('');
const cg = c => (c === 'w' ? 'white' : 'black');
const uciOf = m => m.from + m.to + (m.promotion || '');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const getR = () => ls.get('puzR', { r: 1000, n: 0 });
const rapidPuzzles = () => puzzleList('rapid');

export function learnView(v) {
  const sub = location.hash.slice(1).split('-');
  const page = sub[1] || '';
  if (page === 'eg') return sub[2] ? egPlay(v, sub.slice(2).join('-')) : egList(v);
  if (page === 'lessons') return sub[2] ? lessonView(v, sub[2]) : lessonsList(v);
  if (page === 'rush') return rushView(v);
  if (page === 'vision') return visionView(v);
  hub(v);
}

// ———————————————————— الصفحة الرئيسية ————————————————————
function hub(v) {
  const eg = ls.get('eg', {}), stars = Object.values(eg).reduce((s, x) => s + (x.stars || 0), 0);
  const L = lessons(), done = ls.get('lessons', {});
  const rb = ls.get('rushBest', {}), vb = ls.get('visBest', {});
  const card = (href, icon, t, d, stat) => `<a class="card lcard" href="${href}"><span class="lico">${icon}</span><b>${t}</b><span class="small mute">${d}</span><span class="lstat">${stat}</span></a>`;
  v.innerHTML = `
  <h1>تعلّم</h1>
  <p class="mute" style="margin-top:-6px">نفس أقسام مواقع الشطرنج الكبيرة، بس مبنية على مستواك (${X.S.stats?.rapid ?? 'رابيد'}) ومن مبارياتك أنت.</p>
  <div class="grid g2" style="gap:14px">
    ${card('#learn-lessons', '📘', 'دروس على قدّك', 'كل درس فكرة وحدة، مرتبة حسب اللي يضيع عليك نقاط أكثر، ومعها أمثلة من مبارياتك.', `${L.filter(l => done[l.id]).length} من ${L.length} دروس`)}
    ${card('#learn-eg', '♔', 'تمارين النهايات', 'المات الأساسي ونهايات البيادق ضد المحرك، ونهايات من مبارياتك ضيعت فيها.', `${stars} نجمة`)}
    ${card('#learn-rush', '⚡', 'سباق الألغاز', 'حل أكبر عدد ألغاز قبل ما يخلص الوقت. ٣ أخطاء وتطلع. الألغاز من مبارياتك وتصعب شوي شوي.', `أحسن نتيجة: ${rb[3] ?? 0} (٣ دقايق) · ${rb[5] ?? 0} (٥ دقايق)`)}
    ${card('#learn-vision', '◎', 'رؤية اللوحة', 'تعرف أسماء المربعات بسرعة بدون ما تفكر. يساعدك تقرا الخطوط وتحسب أسرع.', `أحسن نتيجة: ${vb.w ?? 0} بالأبيض · ${vb.b ?? 0} بالأسود`)}
  </div>`;
}
const back = (href, t) => `<p style="margin:0 0 10px"><a href="${href}">→ ${t}</a></p>`;

// ———————————————————— الدروس ————————————————————
const LESSONS = [
  { id: 'cct', t: 'قبل كل نقلة: كش، أكل، تهديد', th: ['hanging', 'defend'], body: [
    'أكثر أخطاءك في النقلات ١١ إلى ٢٠، يعني بعد ما تخلص الافتتاح على طول. هني المواقف تصير معقدة والقطع تتلاقى.',
    'قبل ما تلعب، سوّ هالفحص بالترتيب: (١) وش الكشوش اللي عندي؟ (٢) وش الأكل اللي عندي؟ (٣) وش التهديد اللي أقدر أسويه؟',
    'بعدها نفس الفحص للخصم: لو لعبت نقلتي، وش أقوى كش أو أكل أو تهديد عنده؟',
    'إذا لقيت نقلة حلوة، دوّر على أحسن منها قبل لا تلعب.'] },
  { id: 'hanging', t: 'القطع المعلّقة', th: ['hanging'], body: [
    'قطعة معلّقة يعني ما عليها حماية، أو عليها مهاجمين أكثر من الحماة.',
    'كل ما تحرك قطعة، اسأل: هالقطعة كانت تحمي شي؟ (أغلب القطع اللي تطيح عندك تطيح لأنك حركت اللي يحميها).',
    'وكل ما الخصم يلعب، اسأل: وش ترك بدون حماية؟ الأكل المجاني أسهل طريقة تكسب.'] },
  { id: 'fork', t: 'الشوكة', th: ['fork'], body: [
    'الشوكة: قطعة وحدة تهاجم قطعتين أو أكثر مع بعض، والخصم ما يقدر ينقذ إلا وحدة.',
    'الحصان أخطر قطعة في الشوك لأنه يهاجم بطريقة ما تتوقعها. انتبه للملك والوزير لما يكونون على مسافة حركة حصان من بعض.',
    'دوّر على الشوكة مع كش: الخصم لازم يحرك ملكه، وأنت تاخذ الثانية.'] },
  { id: 'pin', t: 'التثبيت', th: ['pin'], body: [
    'التثبيت: تهاجم قطعة، ووراها على نفس الخط قطعة أغلى منها (أو الملك). إذا تحركت تطيح اللي وراها.',
    'إذا الملك ورا القطعة، القطعة ما تقدر تتحرك أبداً (تثبيت كامل).',
    'لما تلقى قطعة مثبتة: هاجمها مرة ثانية، خصوصاً بالبيادق، لأنها ما تقدر تهرب.'] },
  { id: 'skewer', t: 'السيخ', th: ['skewer'], body: [
    'السيخ عكس التثبيت: القطعة الغالية قدام، والأرخص وراها. تهاجم الغالية، تهرب، وتاخذ اللي وراها.',
    'أكثر شي يصير على الملك والوزير بالقلعة أو الفيل، خصوصاً في النهايات.'] },
  { id: 'disc', t: 'الهجوم المكشوف', th: ['discovered'], body: [
    'تحرك قطعة، وتنكشف وراها قطعة طويلة (وزير، قلعة، فيل) تهاجم شي.',
    'الحلو فيه إن القطعة اللي تحركت تقدر تهاجم شي ثاني بنفس الوقت، فيصير عندك تهديدين.',
    'وإذا كان الهجوم المكشوف كش، القطعة اللي تحركت تقدر تاخذ أي شي تبيه.'] },
  { id: 'mate', t: 'المات والصف الأخير', th: ['mate1', 'mate2', 'mate3', 'backrank'], body: [
    'دايماً شيك على الكشوش قبل أي شي: أحياناً في مات وأنت تدوّر على مادة.',
    'مات الصف الأخير: الملك مسكّر ببيادقه وما عنده مربع. خلّي لملكك "شبّاك" (بيدق h3 أو g3) لما يجي وقت مناسب.'] },
  { id: 'sac', t: 'التضحية والنقلة الهادية', th: ['sacrifice', 'quiet'], body: [
    'بعض الحلول تبدأ بنقلة تخسر فيها مادة أو ما فيها أكل ولا كش، وبعدها تكسب أكثر.',
    'لما تشوف إن الخصم ملكه مكشوف أو قطعه مو متناسقة، فكّر: وش لو ضحيت؟ احسب لين النهاية قبل لا تلعب.'] },
  { id: 'open', t: 'مبادئ الافتتاح: لا تطلع الوزير بدري', th: ['opening'], href: '#openings', body: [
    'الوزير إذا طلع بدري يصير هدف: الخصم يطوّر قطعه وهو يهاجمه، وأنت تضيع نقلات وأنت تهرّبه. شجرة «افتتاحياتي» توريك وين بالضبط تخسر في افتتاحاتك.',
    'القاعدة: طوّر الأحصنة والأفيال أول، بيّت، وبعدها الوزير والقلاع.',
    'ولما الخصم يطلع وزيره بدري (مثل 2.Qh5)، لا تخاف: احمِ، وطوّر قطعك وأنت تهاجمه (Nc6، g6، Nf6).'] },
  { id: 'end', t: 'نهايات البيادق والمعارضة', th: ['endgame'], href: '#learn-eg', body: [
    'في نهايات الملك والبيدق، اللي يتحكم في المربعات قدام البيدق هو اللي يفوز.',
    'المعارضة: الملكين قبال بعض وبينهم مربع واحد. اللي دوره يلعب هو اللي يخسر الموقف، لأنه لازم يفسح.',
    'قاعدة المربع: ارسم مربع من البيدق لين صف الترقية. إذا الملك الثاني يقدر يدخل المربع، يلحق على البيدق.'] },
];
function lessons() {
  let ps = []; try { ps = rapidPuzzles(); } catch {}
  const prog = ls.get('puz', {});
  return LESSONS.map(l => {
    const mine = ps.filter(p => p.th.some(t => l.th.includes(t)));
    const tried = mine.filter(p => prog[p.id]?.done || prog[p.id]?.seen), ok = tried.filter(p => prog[p.id].first).length;
    return { ...l, n: mine.length, ex: mine.sort((a, b) => a.rating - b.rating)[Math.floor(mine.length / 3)] || null, rate: tried.length >= 3 ? ok / tried.length : null };
  }).sort((a, b) => (a.id === 'cct' ? -1 : b.id === 'cct' ? 1 : b.n - a.n));
}
function lessonsList(v) {
  const L = lessons(), done = ls.get('lessons', {});
  v.innerHTML = `${back('#learn', 'تعلّم')}<h1>دروس على قدّك</h1>
  <p class="mute" style="margin-top:-6px">مرتبة حسب كم مرة ضيعت هالفكرة في مبارياتك الرابيد. ابدأ من فوق.</p>
  <div class="lessons">${L.map((l, i) => `<a class="card lrow${done[l.id] ? ' done' : ''}" href="#learn-lessons-${l.id}"><span class="lnum">${i + 1}</span><span><b>${esc(l.t)}</b><span class="small mute">${l.n ? `طلعت في أخطاءك ${l.n} مرة` : 'أساسيات'}${l.rate != null ? ` · تحلها ${Math.round(l.rate * 100)}% من أول مرة` : ''}</span></span>${done[l.id] ? '<span class="ktag ok">خلصته</span>' : ''}</a>`).join('')}</div>`;
}
function lessonView(v, id) {
  const l = lessons().find(x => x.id === id); if (!l) return lessonsList(v);
  const done = ls.get('lessons', {});
  const S = X.S, ex = l.ex, g = ex && S.games.find(x => x.id === ex.gid);
  v.innerHTML = `${back('#learn-lessons', 'كل الدروس')}
  <div class="review">
    <div class="boardcol">${ex ? '<div class="boardwrap" id="lb"></div><div class="nav" id="nav"></div>' : ''}</div>
    <div class="side">
      <div class="card"><h1 class="ptitle">${esc(l.t)}</h1>
        ${l.n ? `<p class="small mute">هالفكرة طلعت في أخطاءك ${l.n} مرة في مبارياتك الرابيد${l.rate != null ? `، وتحلها ${Math.round(l.rate * 100)}% من أول مرة في الألغاز` : ''}.</p>` : ''}
        <ol class="lbody">${l.body.map(p => `<li>${nota(p)}</li>`).join('')}</ol>
      </div>
      ${ex ? `<div class="coach" id="lcoach"><div><b>مثال من مبارياتك</b><span>ضد ${esc(ex.opp)} لعبت ${nota(ex.played)}. دورك بـ${ex.color === 'w' ? 'الأبيض' : 'الأسود'}: لقيت الفكرة؟ حرّك على اللوحة.</span></div></div>` : ''}
      <div class="row btnrow">
        ${l.n ? `<button type="button" id="lpr">تدرّب: ألغاز ${esc(THEMES[l.th[0]] || '')} من مبارياتك (${l.n})</button>` : ''}
        ${l.href ? `<a class="btn ghost" href="${l.href}">${l.href === '#openings' ? 'روح لافتتاحياتي' : 'روح لتمارين النهايات'}</a>` : ''}
      </div>
      <button type="button" class="ghost" id="ldone">${done[l.id] ? 'خلصته ✓' : 'علّمه إني خلصته'}</button>
    </div>
  </div>`;
  $('#ldone').onclick = () => { const d = ls.get('lessons', {}); d[l.id] = !d[l.id]; ls.set('lessons', d); X.go('learn-lessons-' + l.id); };
  if ($('#lpr')) $('#lpr').onclick = () => { ls.set('puzMode', 'theme'); ls.set('puzTheme', l.th[0]); ls.set('tcf', 'rapid'); X.go('puzzles'); };
  if (!ex) return;
  // المثال: نفس اللغز من مباراتك، تحله هني
  const board = new Board($('#lb'), { ...S.prefs, evalbar: true }, { onUserMove: tryEx });
  board.setEvalBar(null, true);
  board.flip(cg(ex.color));
  let solved = false;
  board.show(ex.fen, { onlyColor: cg(ex.color) });
  $('#nav').innerHTML = navButtons(['first', 'flip']);
  $('#nav').onclick = e => { const k = e.target.closest('button')?.dataset.k; if (k === 'flip') board.flip(); if (k === 'first') { solved = false; board.show(ex.fen, { onlyColor: cg(ex.color) }); board.setEvalBar(null, true); } };
  function tryEx(m) {
    if (solved) return;
    const u = uciOf(m), ok = [ex.best, ex.alt].filter(Boolean).some(x => x === u || (x.length === 5 && x.slice(0, 4) === u.slice(0, 4)));
    const line = pvToSan(ex.fen, ex.pv, 5).join(' ');
    if (ok) {
      solved = true; play('correct');
      const t = S.analyses[ex.gid]?.evals?.[ex.ply]?.[0]; if (t) board.setEvalBar({ cp: t[0] ?? undefined, mate: t[1] ?? undefined, mateWinner: t[2] ?? undefined });
      $('#lcoach').innerHTML = `${classIcon('best')}<div><b style="color:${CLASSES.best.color}">صح!</b><span>الخط: ${nota(line)}</span></div>`;
    } else {
      play('wrong');
      $('#lcoach').innerHTML = `${classIcon('mistake')}<div><b style="color:${CLASSES.mistake.color}">مو هذي</b><span>طبّق الفحص: كش، أكل، تهديد. </span><button type="button" class="ghost sm" id="lsol">وريني الحل</button></div>`;
      $('#lsol').onclick = () => { solved = true; board.show(ex.fen, { interactive: false, arrows: [{ orig: ex.best.slice(0, 2), dest: ex.best.slice(2, 4), brush: 'green' }] }); $('#lcoach').innerHTML = `<div><b>الحل</b><span>${nota(line)}</span></div>`; };
      setTimeout(() => !solved && board.show(ex.fen, { onlyColor: cg(ex.color) }), 700);
    }
  }
}

// ———————————————————— تمارين النهايات ————————————————————
const EG = [
  { id: 'q', g: 'مات أساسي', t: 'وزير وملك ضد ملك', fen: '8/8/3k4/8/8/8/8/Q3K3 w - - 0 1', goal: 'mate', par: 10,
    tips: ['حرّك الوزير على مسافة "حركة حصان" من ملك الخصم: يضيّق عليه بدون كش.', 'لما يوصل الملك للطرف، جيب ملكك يساعد.', 'انتبه من التعادل بالـ Stalemate: إذا ملك الخصم ما عنده ولا نقلة وهو مو في كش، تعادل!'] },
  { id: 'rr', g: 'مات أساسي', t: 'قلعتين ضد ملك (السلّم)', fen: '8/8/8/4k3/8/8/8/R3K2R w - - 0 1', goal: 'mate', par: 10,
    tips: ['قلعة تسكّر صف، والثانية تكش على الصف اللي بعده. تتبادلون مثل السلّم.', 'إذا الملك قرّب من قلعتك، ودّها للطرف الثاني من اللوحة.'] },
  { id: 'r', g: 'مات أساسي', t: 'قلعة وملك ضد ملك', fen: '8/8/8/3k4/8/8/8/R3K3 w - - 0 1', goal: 'mate', par: 20,
    tips: ['القلعة تسوي "صندوق" حول ملك الخصم، وكل شوي تصغّره.', 'ملكك لازم يشارك: يوقف قبال ملك الخصم (معارضة) وبعدها القلعة تكش.', 'لما القلعة تنهاجم، بعّدها للطرف الثاني من نفس الصف.'] },
  { id: 'opp', g: 'نهايات البيادق', t: 'المعارضة: رقّي البيدق', fen: '4k3/8/4K3/4P3/8/8/8/8 w - - 0 1', goal: 'promote',
    tips: ['ملكك قدام البيدق، وهذا أهم شي.', 'لا تدف البيدق بسرعة: خل الملك يفتح الطريق أول.', 'إذا لعبت Kd6 أو Kf6 تاخذ المعارضة وملك الخصم لازم يفسح.'] },
  { id: 'key', g: 'نهايات البيادق', t: 'المربعات المفتاحية', fen: '8/8/4k3/8/8/4K3/4P3/8 w - - 0 1', goal: 'promote',
    tips: ['البيدق ما يتقدم لحاله. أول شي ملكك يوصل لقدام البيدق (المربعات d5 و e5 و f5).', 'إذا دفيت البيدق أول، الخصم يسكّر عليه وتصير تعادل.'] },
  { id: 'sq', g: 'نهايات البيادق', t: 'قاعدة المربع: سباق البيدق', fen: '8/8/8/k7/8/8/5P2/6K1 w - - 0 1', goal: 'promote',
    tips: ['ارسم مربع من البيدق لين صف الترقية. إذا ملك الخصم برا المربع، ما يلحق.', 'هني ملك الخصم برا المربع: دف البيدق على طول.'] },
  { id: 'def', g: 'نهايات البيادق', t: 'دفاع: وقّف البيدق (تعادل)', fen: '8/4k3/8/8/4P3/4K3/8/8 b - - 0 1', goal: 'draw', hold: 20,
    tips: ['أنت الأسود. خل ملكك قدام البيدق دايماً.', 'لما ملك الخصم يتقدم، خذ المعارضة: وقّف قباله وبينكم مربع.', 'إذا انجبرت ترجع، ارجع على طول قدام البيدق (مو على الجنب).'] },
  { id: 'luc', g: 'المستوى الجاي', t: 'لوسينا: بناء الجسر', fen: '1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1', goal: 'promote',
    tips: ['أول شي كش بالقلعة عشان تبعّد ملك الخصم عن البيدق (Rd1+).', 'بعدين القلعة للصف الرابع (Rd4): هذا "الجسر" اللي يحمي ملكك من الكشوش.', 'الملك يطلع، ولما تجي الكشوش، القلعة تتدخل بينهم.'] },
  { id: 'phi', g: 'المستوى الجاي', t: 'فيليدور: دفاع القلعة (تعادل)', fen: '4k3/R7/8/3PK3/8/8/8/1r6 b - - 0 1', goal: 'draw', hold: 20,
    tips: ['أنت الأسود. خل قلعتك على الصف السادس (Rb6) لين البيدق يتقدم.', 'لما البيدق يوصل الصف السادس، القلعة تروح ورا وتكش الملك من تحت.'] },
];
function gameEndgames() {
  const S = X.S, out = [];
  for (const g of S.games) {
    if (out.length && out.at(-1).game === g) continue;
    if (g.tclass !== 'rapid' || !S.analyses[g.id]) continue;
    X.lite(g.id); const L = S.analyses[g.id].lite; if (!L?.bad) continue;
    for (const b of L.bad) {
      if ((b.p % 2 ? 'b' : 'w') !== g.color || L.ph[b.p] !== 'e' || !b.f) continue;
      const goal = b.e >= 80 ? 'win' : b.e >= 40 ? 'draw' : null; if (!goal) continue;
      if (out.some(o => o.game === g)) break; // تمرين واحد من كل مباراة
      out.push({ id: 'g' + g.id.slice(-8) + b.p, g: 'من مبارياتك', t: `ضد ${g.opp} · ${new Date(g.end).toLocaleDateString('en-GB')}`, fen: b.f, goal, hold: 20, game: g, played: b.s, end: g.end,
        tips: [goal === 'win' ? `كنت فايز هني (${b.e}%)، ولعبت ${b.s} وضيعتها. حوّل الفوز ضد المحرك.` : `كان الموقف متعادل تقريباً، ولعبت ${b.s} وخسرت. ثبّت التعادل ضد المحرك.`, 'خذ وقتك. احسب قبل كل نقلة.'] });
    }
  }
  return out.sort((a, b) => b.end - a.end).slice(0, 15);
}
const allEg = () => [...EG, ...gameEndgames()];
function egList(v) {
  const prog = ls.get('eg', {});
  const groups = {}; for (const d of allEg()) (groups[d.g] ||= []).push(d);
  const goalAr = { mate: 'مات', promote: 'رقّي وافوز', draw: 'تعادل', win: 'افوز' };
  v.innerHTML = `${back('#learn', 'تعلّم')}<h1>تمارين النهايات</h1>
  <p class="mute" style="margin-top:-6px">تلعب ضد المحرك كامل. المات الأساسي ونهايات البيادق هي اللي تحتاجها في مستواك. «المستوى الجاي» لما تخلص اللي قبلها.</p>
  ${Object.entries(groups).map(([gname, ds]) => `<h2 style="margin-top:22px">${gname}</h2><div class="grid g3 egs">${ds.map(d => { const p = prog[d.id]; return `<a class="card egc" href="#learn-eg-${d.id}"><b>${esc(d.t)}</b><span class="small mute">الهدف: ${goalAr[d.goal]}${d.par ? ` في ${d.par} نقلات أو أقل` : ''}${d.played ? ` · لعبت ${esc(d.played)}` : ''}</span><span class="stars">${[1, 2, 3].map(i => `<i class="${p?.stars >= i ? 'on' : ''}">★</i>`).join('')}</span></a>`; }).join('')}</div>`).join('')}`;
}
function egPlay(v, id) {
  const S = X.S;
  const d = allEg().find(x => x.id === id); if (!d) return egList(v);
  const me = d.fen.split(' ')[1];
  v.innerHTML = `${back('#learn-eg', 'كل التمارين')}
  <div class="review">
    <div class="boardcol"><div class="boardwrap" id="eb"></div><div class="nav" id="nav">${navButtons(['first', 'prev', 'next', 'last', 'flip'])}</div></div>
    <div class="side">
      <div class="card"><span class="small mute">${esc(d.g)}</span><h1 class="ptitle">${esc(d.t)}</h1>
        <p><b>الهدف:</b> ${{ mate: `كش مات${d.par ? ` (الممتاز ${d.par} نقلات أو أقل)` : ''}`, promote: 'رقّي البيدق وخل الموقف فايز', draw: `لا تخسر: صمد ${d.hold} نقلة أو خذ تعادل`, win: 'حوّل الموقف لفوز' }[d.goal]}. أنت ${me === 'w' ? 'الأبيض' : 'الأسود'}.</p>
        <details open><summary style="cursor:pointer;font-weight:700">نصايح</summary><ul class="small">${d.tips.map(t => `<li>${nota(t)}</li>`).join('')}</ul></details>
      </div>
      <div class="coach" id="ecoach"><div><b>دورك</b><span class="mute">العب نقلتك.</span></div></div>
      <div class="row btnrow"><button type="button" class="ghost" id="ehint">تلميح</button><button type="button" class="ghost" id="eundo">ارجع نقلة</button><button type="button" class="ghost" id="ere">من جديد</button></div>
      <div class="moves" id="emv"></div>
    </div>
  </div>`;
  const board = new Board($('#eb'), { ...S.prefs, evalbar: true }, { onUserMove: userMove });
  board.flip(cg(me));
  const eng = () => X.getLive();
  let c, hist, mine, hints, over, gen = 0, startEv = null;
  function reset() {
    gen++; c = new Chess(d.fen); hist = [d.fen]; mine = 0; hints = 0; over = false;
    board._shown = false; board.show(d.fen, { onlyColor: cg(me), premove: true }); board.setEvalBar(null, true);
    coach('دورك', 'العب نقلتك.'); moves();
    eng().newGame();
  }
  const coach = (b, s, cls, extra = '') => { $('#ecoach').innerHTML = `${cls ? classIcon(cls) : ''}<div><b ${cls ? `style="color:${CLASSES[cls].color}"` : ''}>${b}</b><span>${s}</span>${extra}</div>`; };
  function moves() {
    const sans = c.history();
    const start = (me === 'w' ? 0 : 1);
    $('#emv').innerHTML = sans.map((s, i) => { const p = start + i; return `${p % 2 === 0 ? `<span class="n">${p / 2 + 1}.</span>` : i === 0 ? '<span class="n">1.</span><span class="dots">…</span>' : ''}<button type="button">${esc(s)}</button>`; }).join('');
  }
  const evMe = l => moverPct(l, me);
  async function userMove(m) {
    if (over || c.turn() !== me) return;
    c.move(m.san); hist.push(c.fen()); mine++; moves();
    const my = ++gen;
    if (await checkEnd()) return;
    board.show(c.fen(), { lastMove: [m.from, m.to], onlyColor: cg(me), premove: true });
    coach('المحرك يفكر…', '');
    const r = await eng().analyze(c.fen(), { depth: 16, maxTime: 2500 });
    if (my !== gen) return;
    const l = r.lines[0]; board.setEvalBar(l);
    const p = evMe(l);
    // هل ضيعت الهدف؟
    if ((d.goal === 'mate' || d.goal === 'promote' || d.goal === 'win') && p < 70) return fail('ضيعت الفوز', `بعد ${m.san} الموقف صار ${p < 30 ? 'خسران' : 'تعادل'}. ارجع النقلة وجرّب غيرها.`);
    if (d.goal === 'draw' && p < 12) return fail('صار خسران', `بعد ${m.san} الخصم يفوز. ارجع النقلة وجرّب غيرها.`);
    // دور المحرك
    const u = l?.pv?.[0] || r.best; if (!u) return;
    await sleep(250);
    if (my !== gen) return;
    const mv = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); hist.push(c.fen()); moves();
    board.show(c.fen(), { lastMove: [mv.from, mv.to], onlyColor: cg(me), premove: true }); moveSound(mv, c);
    setTimeout(() => { if (!over && c.turn() === me) board.playPremove(); }, 30);
    if (await checkEnd()) return;
    if (d.goal === 'draw' && mine >= d.hold) return win(`صمدت ${mine} نقلة والموقف ما زال تعادل.`);
    if (d.goal === 'win' && mine >= 30 && p >= 95) return win('الموقف فايز تماماً. حوّلته.');
    coach('دورك', d.goal === 'mate' ? `نقلة ${mine}${d.par ? ` من ${d.par}` : ''}` : `نقلة ${mine}${d.hold && d.goal === 'draw' ? ` من ${d.hold}` : ''}`);
  }
  async function checkEnd() {
    if (c.isCheckmate()) { const iWon = c.turn() !== me; if (iWon) return win(`كش مات في ${mine} ${mine > 2 && mine < 11 ? "نقلات" : "نقلة"}.`), true; return fail('خسرت', 'انكشيت مات.'), true; }
    if (c.isDraw() || c.isStalemate() || c.isInsufficientMaterial() || c.isThreefoldRepetition()) {
      if (d.goal === 'draw' || (c.isInsufficientMaterial() && d.goal === 'draw')) return win('تعادل. هذا المطلوب.'), true;
      return fail(c.isStalemate() ? 'تعادل بالـ Stalemate!' : 'صار تعادل', c.isStalemate() ? 'ملك الخصم ما عنده نقلات وهو مو في كش. خله دايماً عنده مربع لين تكش مات.' : 'الهدف كان الفوز.'), true;
    }
    if (d.goal === 'promote' && c.history({ verbose: true }).at(-1)?.promotion && c.turn() !== me) {
      const r = await eng().analyze(c.fen(), { depth: 14, maxTime: 1500 });
      if (evMe(r.lines[0]) >= 90) return win(`رقّيت البيدق في ${mine} ${mine > 2 && mine < 11 ? "نقلات" : "نقلة"} والموقف فايز.`), true;
    }
    return false;
  }
  function win(msg) {
    over = true; gen++; play('correct'); logAct('eg');
    let stars = 3;
    if (d.par) stars = mine <= d.par ? 3 : mine <= d.par * 1.5 ? 2 : 1;
    stars = Math.max(1, stars - Math.min(2, hints));
    const P = ls.get('eg', {}); if (!P[d.id] || P[d.id].stars < stars) { P[d.id] = { stars, moves: mine }; ls.set('eg', P); }
    board.show(c.fen(), { interactive: false, lastMove: board.cg.state.lastMove });
    coach(`أحسنت! ${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}`, `${msg}${hints ? ` (استخدمت ${hints} تلميح)` : ''}`, 'best', `<div class="row" style="margin-top:8px"><a class="btn sm" href="#learn-eg">التمرين التالي</a></div>`);
  }
  function fail(t, s) { over = true; gen++; play('wrong'); board.show(c.fen(), { interactive: false }); coach(t, s, 'mistake'); }
  $('#ere').onclick = reset;
  $('#eundo').onclick = () => {
    gen++; eng().stop();
    // نرجع لين يصير دورك
    if (hist.length < 2) return;
    do { hist.pop(); c.undo(); } while (hist.length > 1 && c.turn() !== me);
    mine = c.history({ verbose: true }).filter(m => m.color === me).length; over = false;
    board.show(c.fen(), { onlyColor: cg(me), premove: true }); coach('دورك', 'جرّب نقلة ثانية.'); moves();
  };
  $('#ehint').onclick = async () => {
    if (over || c.turn() !== me) return;
    hints++;
    const r = await eng().analyze(c.fen(), { depth: 16, maxTime: 2000 });
    const u = r.lines[0]?.pv?.[0]; if (!u) return;
    board.cg.setAutoShapes([{ orig: u.slice(0, 2), dest: u.slice(2, 4), brush: 'green' }]);
    board.setEvalBar(r.lines[0]);
    $('#ehint').dataset.u = u;
  };
  let viewI = null;
  const nav = k => {
    if (k === 'flip') return board.flip();
    const n = hist.length - 1; let i = viewI ?? n;
    i = k === 'first' ? 0 : k === 'prev' ? i - 1 : k === 'next' ? i + 1 : n; i = Math.max(0, Math.min(n, i));
    viewI = i === n ? null : i;
    board.show(hist[i], viewI == null && !over ? { onlyColor: cg(me), premove: true } : { interactive: false });
  };
  $('#nav').onclick = e => { const k = e.target.closest('button')?.dataset.k; if (k) nav(k); };
  bindNavKeys(nav);
  reset();
}

// ———————————————————— سباق الألغاز ————————————————————
function rushView(v) {
  const S = X.S;
  const pool = rapidPuzzles().filter(p => p.best);
  const best = ls.get('rushBest', {});
  const mode = ls.get('rushMode', 3);
  v.innerHTML = `${back('#learn', 'تعلّم')}
  <div class="review">
    <div class="boardcol"><div class="boardwrap" id="rb"></div></div>
    <div class="side">
      <div class="card"><h1 class="ptitle">سباق الألغاز</h1>
        <p class="small mute">ألغاز من مبارياتك، تبدأ سهلة وتصعب شوي شوي. النقلة الأولى بس. غلطة = ✕، وثلاث ✕ وتطلع.</p>
        <div class="chips" id="rmode">${[[3, '٣ دقايق'], [5, '٥ دقايق'], [0, 'بدون وقت']].map(([k, t]) => `<button type="button" class="chip" data-m="${k}" aria-pressed="${mode === k}">${t}</button>`).join('')}</div>
        <div class="stats3" style="margin-top:12px"><div><b id="rs">0</b><span>حليت</span></div><div><b id="rt">${mode ? mode + ':00' : '∞'}</b><span>الوقت</span></div><div><b id="rx" class="strikes">—</b><span>أخطاء</span></div></div>
        <p class="small mute" style="margin:8px 0 0">أحسن نتيجة: ${best[mode] ?? 0}</p>
      </div>
      <div class="coach" id="rcoach"><div><b>جاهز؟</b><span class="mute">${pool.length} لغز من مبارياتك الرابيد.</span></div></div>
      <button type="button" id="rgo" class="big-btn">ابدأ</button>
    </div>
  </div>`;
  $$('#rmode .chip').forEach(c => (c.onclick = () => { ls.set('rushMode', +c.dataset.m); X.go('learn-rush'); }));
  const board = new Board($('#rb'), { ...S.prefs, evalbar: false }, { onUserMove: tryMove });
  board.setEvalBar(null, true);
  let P = null, score = 0, strikes = 0, t0 = 0, timer = null, used = new Set(), level, running = false;
  X.cleanup(() => clearInterval(timer));
  function pick() {
    const cands = pool.filter(p => !used.has(p.id) && p.rating >= level - 60).sort((a, b) => a.rating - b.rating).slice(0, 6);
    const p = cands[Math.floor(Math.random() * cands.length)] || pool.find(p => !used.has(p.id));
    if (p) used.add(p.id);
    return p;
  }
  function next() {
    P = pick(); if (!P) return end('خلصت كل الألغاز!');
    board._shown = false; board.flip(cg(P.color));
    const g = S.games.find(x => x.id === P.gid);
    let lm; try { const t = new Chess(); for (let i = 0; i < P.ply - 1; i++) t.move(g.sans[i]); const m = t.move(g.sans[P.ply - 1]); lm = [m.from, m.to]; } catch {}
    board.show(P.fen, { onlyColor: cg(P.color), lastMove: lm });
    $('#rcoach').innerHTML = `<div><b>دورك بـ${P.color === 'w' ? 'الأبيض' : 'الأسود'}</b><span class="mute">صعوبة ~${P.rating}</span></div>`;
  }
  function tryMove(m) {
    if (!running) return;
    const u = uciOf(m);
    const ok = [P.best, P.alt].filter(Boolean).some(x => x === u || (x.length === 5 && x.slice(0, 4) === u.slice(0, 4)));
    if (ok) { score++; level += 30; play('correct'); $('#rs').textContent = score; }
    else {
      strikes++; play('wrong'); $('#rx').textContent = '✕'.repeat(strikes);
      const s = pvToSan(P.fen, [P.best], 1)[0];
      toast(`الصح كان ${s}`, 1500);
      if (strikes >= 3) return end('ثلاث أخطاء.');
    }
    setTimeout(() => running && next(), ok ? 250 : 700);
  }
  function end(why) {
    running = false; clearInterval(timer);
    board.show(P?.fen || new Chess().fen(), { interactive: false });
    const B = ls.get('rushBest', {}), rec = score > (B[mode] ?? 0);
    if (rec) { B[mode] = score; ls.set('rushBest', B); }
    logAct('rush');
    $('#rcoach').innerHTML = `${classIcon(rec ? 'great' : 'best')}<div><b>النتيجة: ${score}</b><span>${why} ${rec ? 'رقم قياسي جديد! 🎉' : `أحسن نتيجة لك ${B[mode] ?? 0}.`}</span></div>`;
    $('#rgo').hidden = false; $('#rgo').textContent = 'مرة ثانية';
    play('end');
  }
  $('#rgo').onclick = () => {
    score = 0; strikes = 0; used = new Set(); level = Math.max(500, getR().r - 350); running = true;
    $('#rs').textContent = 0; $('#rx').textContent = '—'; $('#rgo').hidden = true;
    t0 = Date.now(); clearInterval(timer);
    if (mode) timer = setInterval(() => {
      const left = mode * 60e3 - (Date.now() - t0);
      if (left <= 0) { $('#rt').textContent = '0:00'; return end('خلص الوقت.'); }
      const s = Math.ceil(left / 1000); $('#rt').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      if (s === 10) play('lowtime');
    }, 250);
    play('start'); next();
  };
}

// ———————————————————— رؤية اللوحة ————————————————————
function visionView(v) {
  const S = X.S;
  let color = ls.get('visColor', 'w');
  const best = ls.get('visBest', {});
  v.innerHTML = `${back('#learn', 'تعلّم')}
  <div class="review">
    <div class="boardcol"><div class="boardwrap vis" id="vb"><div class="vtarget" id="vt"></div></div></div>
    <div class="side">
      <div class="card"><h1 class="ptitle">رؤية اللوحة</h1>
        <p class="small mute">يطلع لك اسم مربع، اضغطه بأسرع وقت. عندك ٣٠ ثانية. الأرقام والحروف مخفية على اللوحة.</p>
        <div class="chips" id="vcol"><button type="button" class="chip" data-c="w" aria-pressed="${color === 'w'}">بالأبيض</button><button type="button" class="chip" data-c="b" aria-pressed="${color === 'b'}">بالأسود</button></div>
        <div class="stats3" style="margin-top:12px"><div><b id="vs">0</b><span>صح</span></div><div><b id="vtm">0:30</b><span>الوقت</span></div><div><b>${best[color] ?? 0}</b><span>أحسن نتيجة</span></div></div>
      </div>
      <div class="coach" id="vcoach"><div><b>جاهز؟</b><span class="mute">نصيحة: الملك الأبيض يبدأ على e1، والوزير على d1 (الوزير على لونه).</span></div></div>
      <button type="button" id="vgo" class="big-btn">ابدأ</button>
    </div>
  </div>`;
  $$('#vcol .chip').forEach(c => (c.onclick = () => { ls.set('visColor', c.dataset.c); X.go('learn-vision'); }));
  const bw = $('#vb'); const holder = document.createElement('div'); bw.prepend(holder);
  const board = new Board(holder, { ...S.prefs, coords: false, evalbar: false }, {});
  board.setEvalBar(null, true); board.flip(cg(color));
  board.cg.set({ fen: '8/8/8/8/8/8/8/8', movable: { color: undefined }, viewOnly: false, draggable: { enabled: false }, selectable: { enabled: true } });
  let target = null, score = 0, running = false, timer = null, t0 = 0;
  X.cleanup(() => clearInterval(timer));
  const SQ = [...'abcdefgh'].flatMap(f => [1, 2, 3, 4, 5, 6, 7, 8].map(r => f + r));
  const nextT = () => { let t; do t = SQ[Math.floor(Math.random() * 64)]; while (t === target); target = t; $('#vt').textContent = t; };
  board.cg.set({ events: { select: key => {
    if (!running) return;
    const ok = key === target;
    board.cg.setAutoShapes([{ orig: key, brush: ok ? 'green' : 'red' }]);
    setTimeout(() => board.cg.setAutoShapes([]), 250);
    if (ok) { score++; $('#vs').textContent = score; play('move'); nextT(); } else play('illegal');
    board.cg.selectSquare(null);
  } } });
  $('#vgo').onclick = () => {
    score = 0; running = true; $('#vs').textContent = 0; $('#vgo').hidden = true; t0 = Date.now(); nextT(); play('start');
    $('#vcoach').innerHTML = '<div><b>اضغط المربع</b><span class="mute">بأسرع ما تقدر.</span></div>';
    clearInterval(timer); timer = setInterval(() => {
      const left = 30e3 - (Date.now() - t0);
      if (left <= 0) {
        clearInterval(timer); running = false; $('#vt').textContent = ''; $('#vtm').textContent = '0:00';
        const B = ls.get('visBest', {}), rec = score > (B[color] ?? 0); if (rec) { B[color] = score; ls.set('visBest', B); }
        logAct('vision'); play('end');
        $('#vcoach').innerHTML = `<div><b>النتيجة: ${score}</b><span>${rec ? 'رقم قياسي جديد! 🎉' : `أحسن نتيجة ${B[color] ?? 0}.`} ${score < 15 ? 'جرّب كل يوم دقيقة: بتلاحظ الفرق بسرعة.' : ''}</span></div>`;
        $('#vgo').hidden = false; $('#vgo').textContent = 'مرة ثانية';
        return;
      }
      $('#vtm').textContent = `0:${String(Math.ceil(left / 1000)).padStart(2, '0')}`;
    }, 200);
  };
}
