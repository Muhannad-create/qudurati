// أصوات اللوحة: مصنوعة بالكود (Web Audio) على طابع خشب اللوحة، أو ملفات صوت يرفعها المستخدم من جهازه
let ctx = null;
let vol = 0.7, on = true;
const custom = {}; // kind → AudioBuffer (ملفات المستخدم)
export function soundPrefs(p) { vol = p.vol ?? 0.7; on = p.sound !== false; }

function ac() {
  if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

// ملفات صوت من جهاز المستخدم (تنحفظ في المتصفح)
export const SOUND_KINDS = { move: 'نقلة', capture: 'أكل', castle: 'تبييت', check: 'كش', promote: 'ترقية', start: 'بداية المباراة', end: 'نهاية المباراة', premove: 'بري موف', lowtime: 'الوقت قليل' };
export async function setCustomSound(kind, arrayBuffer) {
  if (!arrayBuffer) { delete custom[kind]; return; }
  const a = ac(); if (!a) return;
  custom[kind] = await a.decodeAudioData(arrayBuffer.slice(0));
}
export const hasCustom = k => !!custom[k];
function playBuf(buf, t) {
  const src = ctx.createBufferSource(); src.buffer = buf;
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(g).connect(ctx.destination); src.start(t);
}

// ضوضاء قصيرة تمر على رنّانات: طقة قطعة خشب على لوحة خشب
const noiseCache = {};
function noise(dur) {
  const k = Math.round(dur * 1000);
  if (noiseCache[k]) return noiseCache[k];
  const n = Math.floor(ctx.sampleRate * dur), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (n * 0.12));
  return (noiseCache[k] = buf);
}
function wood(t, { pitch = 1, gain = 0.8, body = 1, click = 1 } = {}) {
  const a = ctx, out = a.createGain(); out.gain.value = gain * vol; out.connect(a.destination);
  // الضربة (click)
  const src = a.createBufferSource(); src.buffer = noise(0.05);
  const hp = a.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 2600 * pitch; hp.Q.value = 0.9;
  const cg = a.createGain(); cg.gain.value = 0.55 * click;
  src.connect(hp).connect(cg).connect(out);
  // جسم الخشب: رنينين قصار
  for (const [f, q, gg] of [[420, 9, 0.9], [980, 7, 0.45]]) {
    const r = a.createBiquadFilter(); r.type = 'bandpass'; r.frequency.value = f * pitch; r.Q.value = q;
    const g = a.createGain(); g.gain.value = gg * body;
    src.connect(r).connect(g).connect(out);
  }
  src.start(t);
  // دقّة منخفضة (اللوحة)
  const o = a.createOscillator(), og = a.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(190 * pitch, t); o.frequency.exponentialRampToValueAtTime(90 * pitch, t + 0.07);
  og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.5 * body, t + 0.004); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
  o.connect(og).connect(out); o.start(t); o.stop(t + 0.1);
}
function tone(t, freq, dur, gain = 0.25, type = 'sine') {
  const a = ctx, o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain * vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
}
// جرس ناعم (بداية/نهاية المباراة)
function chime(t, freqs, gap = 0.13, gain = 0.16) {
  freqs.forEach((f, i) => { tone(t + i * gap, f, 0.55, gain, 'sine'); tone(t + i * gap, f * 2, 0.25, gain * 0.25, 'sine'); });
}

export function play(kind) {
  if (!on || !ac()) return;
  const t = ctx.currentTime + 0.005;
  if (custom[kind]) return playBuf(custom[kind], t);
  switch (kind) {
    case 'move': wood(t); break;
    case 'capture': wood(t, { pitch: 1.25, gain: 1, click: 1.6, body: 0.8 }); wood(t + 0.018, { pitch: 0.9, gain: 0.55, click: 0.6 }); break;
    case 'castle': wood(t, { gain: 0.75 }); wood(t + 0.075, { pitch: 1.08, gain: 0.7 }); break;
    case 'check': wood(t, { pitch: 1.35, gain: 0.95, click: 1.4 }); tone(t + 0.01, 880, 0.12, 0.07, 'triangle'); break;
    case 'promote': wood(t); tone(t + 0.03, 784, 0.12, 0.12); tone(t + 0.1, 1175, 0.18, 0.12); break;
    case 'premove': wood(t, { pitch: 1.5, gain: 0.35, body: 0.4 }); break;
    case 'start': chime(t, [659, 988]); break;
    case 'mate': wood(t, { pitch: 1.3, gain: 1 }); chime(t + 0.08, [523, 659, 784]); break;
    case 'end': chime(t, [784, 523]); break;
    case 'lowtime': tone(t, 1400, 0.05, 0.12, 'square'); tone(t + 0.16, 1400, 0.05, 0.12, 'square'); break;
    case 'illegal': tone(t, 160, 0.12, 0.18, 'triangle'); break;
    case 'correct': [660, 880, 1320].forEach((f, i) => tone(t + i * 0.07, f, 0.22, 0.12)); break;
    case 'wrong': tone(t, 330, 0.1, 0.16, 'triangle'); tone(t + 0.1, 247, 0.18, 0.16, 'triangle'); break;
  }
}

// يختار الصوت المناسب لنقلة من chess.js
export function moveSound(m, chess) {
  if (!m) return;
  if (chess?.isCheckmate()) return play('mate');
  if (chess?.inCheck()) return play('check');
  if (m.promotion) return play('promote');
  if (m.flags?.includes('k') || m.flags?.includes('q')) return play('castle');
  if (m.captured) return play('capture');
  play('move');
}
