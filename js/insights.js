// تحليل كل المباريات: إحصائيات + نقاط قوة وضعف + خطة تطوير
import { BAD } from './review.js';

const score = (w, d, n) => (n ? ((w + d / 2) / n) * 100 : null);
function wdl(gs) {
  const w = gs.filter(g => g.res === 'win').length, l = gs.filter(g => g.res === 'loss').length, d = gs.length - w - l;
  return { n: gs.length, w, d, l, s: score(w, d, gs.length) };
}
const family = o => (o || '').split(':')[0].trim();
export const TCLASS = { bullet: 'بوليت', blitz: 'بليتز', rapid: 'رابيد', daily: 'يومي' };
export const TERM = {
  checkmated: 'كش مات', resigned: 'استسلام', timeout: 'انتهاء الوقت', abandoned: 'ترك المباراة',
  agreed: 'تعادل بالاتفاق', repetition: 'تكرار', stalemate: 'تعادل (بات)', insufficient: 'مادة غير كافية',
  timevsinsufficient: 'وقت مقابل مادة غير كافية', '50move': 'قاعدة الخمسين',
};

export function computeInsights(games, reviews) {
  const all = games.filter(g => g.tclass !== 'daily' || true);
  const out = { total: wdl(all), byClass: {}, color: {}, openings: [], terms: { loss: {}, win: {} }, time: {}, hours: [], tilt: null, vsElo: {}, short: null, engine: null };

  // حسب نوع الوقت
  for (const tc of ['bullet', 'blitz', 'rapid', 'daily']) {
    const gs = all.filter(g => g.tclass === tc);
    if (!gs.length) continue;
    const sorted = [...gs].sort((a, b) => a.end - b.end);
    const series = sorted.filter(g => g.myElo).map(g => ({ t: g.end, v: g.myElo }));
    out.byClass[tc] = { ...wdl(gs), series, last: series.at(-1)?.v ?? null, peak: Math.max(...series.map(s => s.v), 0) || null, first: series[0]?.v ?? null };
  }
  out.color.w = wdl(all.filter(g => g.color === 'w'));
  out.color.b = wdl(all.filter(g => g.color === 'b'));

  // الافتتاحيات حسب اللون
  const op = {};
  for (const g of all) {
    const k = g.color + '|' + family(g.opening);
    (op[k] ||= []).push(g);
  }
  out.openings = Object.entries(op).map(([k, gs]) => ({ color: k[0], name: k.slice(2), ...wdl(gs), ids: gs.map(g => g.id) }))
    .sort((a, b) => b.n - a.n);

  // كيف تخسر وكيف تفوز
  for (const g of all) {
    if (g.res === 'loss') out.terms.loss[g.term] = (out.terms.loss[g.term] || 0) + 1;
    if (g.res === 'win') out.terms.win[g.term] = (out.terms.win[g.term] || 0) + 1;
  }

  // إدارة الوقت
  const timed = all.filter(g => g.base > 0 && g.clocks?.length > 10);
  if (timed.length) {
    const my = g => g.clocks.filter((_, i) => (i % 2 === 0) === (g.color === 'w'));
    const lowClock = timed.filter(g => Math.min(...my(g)) < Math.max(g.base * 0.1, 10));
    const openUse = timed.map(g => { const c = my(g); const at = c[Math.min(9, c.length - 1)]; return 1 - at / (g.base + g.inc * 10); }).filter(x => x >= -1);
    const losses = all.filter(g => g.res === 'loss');
    out.time = {
      n: timed.length,
      lowShare: (lowClock.length / timed.length) * 100,
      lowScore: wdl(lowClock).s,
      normalScore: wdl(timed.filter(g => !lowClock.includes(g))).s,
      openUse: (openUse.reduce((s, x) => s + x, 0) / openUse.length) * 100,
      timeoutLossShare: losses.length ? ((out.terms.loss.timeout || 0) / losses.length) * 100 : 0,
    };
  }

  // أوقات اليوم
  const buckets = [['الصبح', 5, 12], ['الظهر والعصر', 12, 17], ['المساء', 17, 22], ['الليل', 22, 29]];
  out.hours = buckets.map(([name, a, b]) => {
    const gs = all.filter(g => { let h = new Date(g.end).getHours(); if (h < 5) h += 24; return h >= a && h < b; });
    return { name, ...wdl(gs) };
  });

  // بعد الخسارة مباشرة (نفس الجلسة: خلال ساعة)
  const sorted = [...all].sort((a, b) => a.end - b.end);
  const after = [];
  for (let i = 1; i < sorted.length; i++) if (sorted[i - 1].res === 'loss' && sorted[i].end - sorted[i - 1].end < 3600e3) after.push(sorted[i]);
  out.tilt = { after: wdl(after), overall: out.total.s };

  // ضد لاعبين أقوى / أضعف
  const withElo = all.filter(g => g.myElo && g.oppElo);
  out.vsElo = {
    higher: wdl(withElo.filter(g => g.oppElo - g.myElo > 50)),
    equal: wdl(withElo.filter(g => Math.abs(g.oppElo - g.myElo) <= 50)),
    lower: wdl(withElo.filter(g => g.myElo - g.oppElo > 50)),
  };
  // خسارات سريعة (أقل من ٢٥ نقلة)
  const losses = all.filter(g => g.res === 'loss');
  out.short = { n: losses.filter(g => g.sans.length <= 50).length, of: losses.length };

  // من تحليل المحرك
  const rv = all.map(g => [g, reviews[g.id]]).filter(([, r]) => r);
  if (rv.length) {
    const ph = { open: [], mid: [], end: [] }, badPer = { open: [0, 0], mid: [0, 0], end: [0, 0] };
    const counts = {}; let accs = [], convert = [0, 0], resist = [0, 0], pressure = [0, 0], calm = [0, 0];
    for (const [g, r] of rv) {
      const s = r.sum[g.color];
      if (s.acc != null) accs.push(s.acc);
      for (const k of ['open', 'mid', 'end']) if (s.phases[k]) { ph[k].push(s.phases[k].acc); badPer[k][0] += s.phases[k].bad; badPer[k][1] += s.phases[k].n; }
      for (const [k, v] of Object.entries(s.counts)) counts[k] = (counts[k] || 0) + v;
      const mine = r.moves.filter(m => m.color === g.color);
      if (mine.some(m => m.ply > 16 && m.epPlayed >= 85)) { convert[1]++; if (g.res === 'win') convert[0]++; }
      if (mine.some(m => m.ply > 16 && m.epPlayed <= 15)) { resist[1]++; if (g.res !== 'loss') resist[0]++; }
      // أخطاء تحت ضغط الوقت
      if (g.base > 0 && g.clocks?.length) for (const m of mine) {
        const clk = g.clocks[m.ply - 1] ?? g.base; // الوقت قبل النقلة تقريباً
        const bucket = clk < Math.max(g.base * 0.15, 15) ? pressure : calm;
        if (m.cls === 'book' || m.cls === 'forced') continue;
        bucket[1]++; if (m.cls === 'blunder' || m.cls === 'mistake' || m.cls === 'miss') bucket[0]++;
      }
    }
    const avg = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
    const myMoves = Object.entries(counts).reduce((s, [k, v]) => s + (k === 'book' ? 0 : v), 0);
    out.engine = {
      n: rv.length, acc: avg(accs), counts, myMoves,
      phases: Object.fromEntries(['open', 'mid', 'end'].map(k => [k, { acc: avg(ph[k]), badRate: badPer[k][1] ? (badPer[k][0] / badPer[k][1]) * 100 : null, n: badPer[k][1] }])),
      blunderPerGame: (counts.blunder || 0) / rv.length,
      missPerGame: (counts.miss || 0) / rv.length,
      convert: { won: convert[0], of: convert[1] },
      resist: { saved: resist[0], of: resist[1] },
      pressure: { rate: pressure[1] ? (pressure[0] / pressure[1]) * 100 : null, n: pressure[1] },
      calm: { rate: calm[1] ? (calm[0] / calm[1]) * 100 : null, n: calm[1] },
    };
  }
  out.sw = strengthsWeaknesses(out);
  return out;
}

const PH = { open: 'الافتتاح', mid: 'وسط اللعب', end: 'النهايات' };

// قواعد نقاط القوة والضعف. كل بند له مجال (area) يربطه بخطة التمرين
function strengthsWeaknesses(I) {
  const S = [], W = [];
  const E = I.engine;
  if (E) {
    const phs = Object.entries(E.phases).filter(([, v]) => v.acc != null && v.n >= 15);
    if (phs.length >= 2) {
      const best = phs.reduce((a, b) => (b[1].acc > a[1].acc ? b : a));
      const worst = phs.reduce((a, b) => (b[1].acc < a[1].acc ? b : a));
      if (best[1].acc - worst[1].acc >= 3) {
        S.push({ area: best[0] === 'open' ? 'opening' : best[0] === 'end' ? 'endgame' : 'middlegame', t: `أقوى مرحلة عندك: ${PH[best[0]]}`, d: `دقتك فيها ${best[1].acc.toFixed(0)}%، أعلى من باقي المراحل.` });
        W.push({ area: worst[0] === 'open' ? 'opening' : worst[0] === 'end' ? 'endgame' : 'middlegame', sev: worst[1].badRate || 5, t: `أضعف مرحلة عندك: ${PH[worst[0]]}`, d: `دقتك فيها ${worst[1].acc.toFixed(0)}%، وتغلط غلطة كبيرة كل ${worst[1].badRate ? Math.round(100 / worst[1].badRate) : '—'} نقلة تقريباً.` });
      }
    }
    if (E.blunderPerGame >= 1) W.push({ area: 'tactics', sev: 10 + E.blunderPerGame * 4, t: 'أخطاء فادحة كثيرة', d: `معدلك ${E.blunderPerGame.toFixed(1)} خطأ فادح في كل مباراة. أغلب النقاط تضيع هنا، مو في الاستراتيجية.` });
    else if (E.n >= 5 && E.blunderPerGame < 0.5) S.push({ area: 'tactics', t: 'قليل الأخطاء الفادحة', d: `معدلك ${E.blunderPerGame.toFixed(1)} خطأ فادح في كل مباراة.` });
    if (E.missPerGame >= 0.5) W.push({ area: 'tactics', sev: 8 + E.missPerGame * 4, t: 'تضيّع فرص الخصم', d: `الخصم يغلط وما تستغل ${E.missPerGame.toFixed(1)} مرة كل مباراة. تحتاج تدور على التكتيك بعد كل نقلة للخصم.` });
    if (E.convert.of >= 3) {
      const r = (E.convert.won / E.convert.of) * 100;
      if (r < 75) W.push({ area: 'conversion', sev: (75 - r) / 3 + 5, t: 'تضيّع المباريات الفايزة', d: `كنت فايز بوضوح في ${E.convert.of} مباراة، وكسبت ${E.convert.won} منها بس (${r.toFixed(0)}%).` });
      else S.push({ area: 'conversion', t: 'تحسم المباريات الفايزة', d: `كسبت ${E.convert.won} من ${E.convert.of} مباراة كنت فيها فايز (${r.toFixed(0)}%).` });
    }
    if (E.resist.of >= 3) {
      const r = (E.resist.saved / E.resist.of) * 100;
      if (r >= 30) S.push({ area: 'defense', t: 'ما تستسلم بسهولة', d: `أنقذت ${E.resist.saved} من ${E.resist.of} مباراة كنت فيها خسران (${r.toFixed(0)}%).` });
    }
    if (E.pressure.rate != null && E.calm.rate != null && E.pressure.n >= 20 && E.pressure.rate > E.calm.rate * 1.6) {
      W.push({ area: 'time', sev: 9, t: 'تنهار تحت ضغط الوقت', d: `لما يكون وقتك قليل تغلط ${E.pressure.rate.toFixed(0)}% من النقلات، مقابل ${E.calm.rate.toFixed(0)}% لما وقتك مرتاح.` });
    }
    if ((E.counts.brilliant || 0) + (E.counts.great || 0) >= Math.max(3, E.n * 0.5)) S.push({ area: 'tactics', t: 'تلقى نقلات قوية', d: `عندك ${E.counts.brilliant || 0} نقلة عبقرية و${E.counts.great || 0} نقلة رائعة في المباريات المحللة.` });
  }
  const T = I.time;
  if (T?.n >= 5) {
    if (T.timeoutLossShare >= 20) W.push({ area: 'time', sev: T.timeoutLossShare / 2, t: 'تخسر بالوقت', d: `${T.timeoutLossShare.toFixed(0)}% من خساراتك بسبب انتهاء الوقت.` });
    if (T.openUse >= 30) W.push({ area: 'time', sev: 6, t: 'تصرف وقت كثير في الافتتاح', d: `تستهلك ${T.openUse.toFixed(0)}% من وقتك في أول ١٠ نقلات.` });
    if (T.lowShare >= 35 && T.lowScore != null && T.normalScore != null && T.lowScore < T.normalScore - 10) W.push({ area: 'time', sev: 7, t: 'توصل لضيق الوقت كثير', d: `في ${T.lowShare.toFixed(0)}% من مبارياتك ينزل وقتك تحت ١٠%، ونتيجتك فيها ${T.lowScore.toFixed(0)}% بدل ${T.normalScore.toFixed(0)}%.` });
    if (T.timeoutLossShare < 8 && T.lowShare < 20) S.push({ area: 'time', t: 'تدير وقتك زين', d: `نادراً توصل لضيق الوقت (${T.lowShare.toFixed(0)}% من المباريات).` });
  }
  if (I.tilt?.after.n >= 6 && I.tilt.overall != null && I.tilt.after.s < I.tilt.overall - 8) W.push({ area: 'mental', sev: 6, t: 'تتأثر بعد الخسارة', d: `في المباراة اللي بعد الخسارة مباشرة نتيجتك ${I.tilt.after.s.toFixed(0)}% مقابل ${I.tilt.overall.toFixed(0)}% بشكل عام.` });
  const ops = I.openings.filter(o => o.n >= Math.max(4, Math.round(I.total.n * 0.01))); // نتجاهل الافتتاحيات اللي لعبتها مرات قليلة
  const good = ops.filter(o => o.s >= 60).sort((a, b) => b.s - a.s)[0];
  const bad = ops.filter(o => o.s <= 40).sort((a, b) => a.s - b.s)[0];
  if (good) S.push({ area: 'opening', t: good.color === 'w' ? `افتتاحيتك القوية: ${good.name}` : `تلعب زين بالأسود في: ${good.name}`, d: `بـ${good.color === 'w' ? 'الأبيض' : 'الأسود'}: نتيجتك ${good.s.toFixed(0)}% في ${good.n} مباراة.` });
  if (bad) W.push({ area: 'opening', sev: (50 - bad.s) / 2 + Math.min(bad.n, 40) / 10, t: bad.color === 'w' ? `افتتاحية تتعبك بالأبيض: ${bad.name}` : `تتعب بالأسود في: ${bad.name}`, d: `بـ${bad.color === 'w' ? 'الأبيض' : 'الأسود'}: نتيجتك ${bad.s.toFixed(0)}% في ${bad.n} مباراة.`, op: bad });
  if (I.short?.of >= 6 && I.short.n / I.short.of >= 0.3) W.push({ area: 'opening', sev: 5 + (I.short.n / I.short.of) * 10, t: 'خسارات سريعة', d: `${I.short.n} من ${I.short.of} خسارة انتهت قبل النقلة ٢٥. غالباً فخ أو خطأ مبكر في الافتتاح.` });
  const { higher } = I.vsElo;
  if (higher?.n >= 5 && higher.s >= 40) S.push({ area: 'mental', t: 'تلعب زين ضد الأقوى منك', d: `نتيجتك ${higher.s.toFixed(0)}% ضد لاعبين تقييمهم أعلى منك.` });
  W.sort((a, b) => b.sev - a.sev);
  return { S, W };
}

// خطة تمرين أسبوعية مبنية على أهم نقاط الضعف
const DRILLS = {
  tactics: [
    'حل ألغاز من أخطائك أنت (صفحة الألغاز) ١٥ دقيقة يومياً',
    'قبل كل نقلة: كش، أكل، تهديد (لك وللخصم)',
    'ارجع لكل مباراة خسرتها وشوف أول خطأ فادح، واكتب ليش ما شفته',
  ],
  opening: [
    'اختار افتتاحية وحدة بالأبيض ووحدة ضد e4 ووحدة ضد d4 والتزم فيها',
    'راجع أول ١٠ نقلات في المباريات اللي خسرتها بالافتتاحية الضعيفة وشوف وين طلعت من الكتاب',
    'افهم الأفكار (وين تروح القطع وأي بيدق تدفع) بدل حفظ النقلات',
  ],
  middlegame: [
    'في كل موقف هادي: وش أضعف قطعة عندي؟ حسّنها',
    'خطط قصيرة من ٣ نقلات بدل نقلة نقلة',
    'راجع مبارياتك المحللة وشوف المواقف اللي نزلت فيها الدقة في وسط اللعب',
  ],
  endgame: [
    'نهايات أساسية: ملك وبيدق ضد ملك، المعارضة، مربع البيدق',
    'نهايات الطوابي: موقف لوسينا وموقف فيليدور',
    'كمّل مباريات التمرين لين النهاية بدل الاستسلام أو التعادل المبكر',
  ],
  conversion: [
    'لما تكون فايز: بدّل القطع، مو البيادق',
    'قبل كل نقلة في موقف فايز: وش أخطر شي يقدر يسويه الخصم؟',
    'تمرن: خذ مواقف فايزة من مبارياتك وكملها ضد صديق',
  ],
  time: [
    'العب رابيد ١٥+١٠ هالأسبوع بدل البوليت والبليتز',
    'قاعدة: الافتتاح بسرعة، وخلّ وقتك للمواقف الحاسمة',
    'لما يبقى ١٠% من وقتك: نقلات بسيطة وآمنة',
  ],
  mental: [
    'بعد خسارتين ورا بعض: وقف ١٠ دقايق أو سكّر الجلسة',
    'حدد عدد مباريات للجلسة قبل ما تبدأ',
    'راجع مباراة وحدة بهدوء بعد كل جلسة',
  ],
  defense: ['في المواقف الصعبة: دور على أصعب نقلة للخصم مو أسهل نقلة لك'],
};
export const AREA = { tactics: 'التكتيك', opening: 'الافتتاح', middlegame: 'وسط اللعب', endgame: 'النهايات', conversion: 'حسم المباريات', time: 'إدارة الوقت', mental: 'الجانب النفسي', defense: 'الدفاع' };

export function buildPlan(I, target, tclass) {
  const cur = I.byClass[tclass]?.last || null;
  const areas = [];
  for (const w of I.sw.W) if (!areas.includes(w.area)) areas.push(w.area);
  if (!areas.length) areas.push('tactics', 'endgame');
  if (!areas.includes('tactics')) areas.push('tactics'); // التكتيك دايماً مفيد تحت ٢٠٠٠
  const focus = areas.slice(0, 3);
  const gap = cur && target ? target - cur : null;
  // تقدير تقريبي جداً: ٣٠–٦٠ نقطة بالشهر مع تمرين منتظم
  const months = gap > 0 ? [Math.ceil(gap / 60), Math.ceil(gap / 30)] : null;
  const days = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
  const week = days.map((d, i) => {
    const a = focus[i % focus.length];
    const items = [DRILLS[a][i % DRILLS[a].length]];
    if (i % 2 === 0) items.push(`العب ٢–٣ مباريات ${TCLASS[tclass] || ''} وراجع وحدة منها هنا`);
    if (i === 6) items.splice(0, 1, 'راجع الأسبوع: حدّث البيانات وشوف تغيّر الدقة والأخطاء');
    return { day: d, area: a, items };
  });
  return { cur, target, gap, months, focus, week };
}
