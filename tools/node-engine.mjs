// تشغيل Stockfish في Node بنفس واجهة المتصفح
import { createRequire } from 'module';
import { Engine } from '../js/engine.js';
const require = createRequire(import.meta.url);
export function nodeEngine() {
  let cb;
  const sf = require('stockfish')('lite-single', line => cb && cb(line));
  const eng = new Engine({ post: c => sf.processCommand(c), onLine: f => (cb = f) });
  eng.terminate = () => sf.terminate();
  return eng;
}
