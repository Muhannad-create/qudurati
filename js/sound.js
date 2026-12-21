// أصوات اللوحة، مصنوعة بالكود (Web Audio) بدون ملفات صوت
let ctx = null;
let vol = 0.7, on = true;
export function soundPrefs(p) { vol = p.vol ?? 0.7; on = p.sound !== false; }

function ac() {
  if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

// طقة خشب: ضوضاء قصيرة مفلترة
function knock(t, { freq = 1800, q = 1.2, dur = 0.06, gain = 0.6 } = {}) {
  const a = ctx, n = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
  const src = a.createBufferSource(); src.buffer = buf;
  const f = a.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = a.createGain(); g.gain.value = gain * vol;
  src.connect(f).connect(g).connect(a.destination); src.start(t);
}
function tone(t, freq, dur, gain = 0.25, type = 'sine') {
  const a = ctx, o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain * vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
}

export function play(kind) {
  if (!on || !ac()) return;
  const t = ctx.currentTime + 0.005;
  switch (kind) {
    case 'move': knock(t, { freq: 1500 }); knock(t + 0.004, { freq: 600, gain: 0.35 }); break;
    case 'capture': knock(t, { freq: 2200, gain: 0.8 }); knock(t + 0.03, { freq: 900, gain: 0.6 }); break;
    case 'castle': knock(t, { freq: 1500 }); knock(t + 0.09, { freq: 1300 }); break;
    case 'check': knock(t, { freq: 1700 }); tone(t + 0.02, 740, 0.16, 0.18, 'triangle'); tone(t + 0.1, 988, 0.2, 0.16, 'triangle'); break;
    case 'promote': knock(t, { freq: 1500 }); tone(t + 0.03, 880, 0.12, 0.15); tone(t + 0.1, 1320, 0.18, 0.15); break;
    case 'mate': [523, 659, 784, 1046].forEach((f, i) => tone(t + i * 0.08, f, 0.5, 0.14, 'triangle')); break;
    case 'end': [392, 523].forEach((f, i) => tone(t + i * 0.12, f, 0.4, 0.15, 'triangle')); break;
    case 'illegal': tone(t, 140, 0.18, 0.25, 'square'); break;
    case 'correct': [660, 880, 1320].forEach((f, i) => tone(t + i * 0.07, f, 0.22, 0.14)); break;
    case 'wrong': tone(t, 300, 0.12, 0.2, 'sawtooth'); tone(t + 0.12, 220, 0.2, 0.2, 'sawtooth'); break;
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
