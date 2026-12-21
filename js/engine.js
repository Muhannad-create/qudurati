// غلاف لمحرك Stockfish (بروتوكول UCI). النتائج دايماً من منظور الأبيض.
import { Chess } from '../vendor/chess.js';

export class Engine {
  // transport: { post(cmd), onLine(cb) } — في المتصفح Worker، وفي Node العملية نفسها
  constructor(transport) {
    this.t = transport;
    this.job = null;
    this.ready = new Promise(r => { this._readyRes = r; });
    this.t.onLine(line => this._line(line));
    this.t.post('uci');
    this.t.post('setoption name Hash value 32');
    this.t.post('isready');
    this.chain = Promise.resolve();
  }
  // في المتصفح: نسخة WASM السريعة، ولو انمنعت نرجع لنسخة asm.js (أبطأ بس تشتغل في كل مكان)
  static browser(url = 'engine/stockfish-19-lite-single.js', fallback = 'engine/stockfish-19-asm.js') {
    let cb, w, ok = false;
    const sent = [];
    const start = u => {
      w = new Worker(u);
      w.onmessage = e => { const l = String(e.data); if (l === 'uciok') ok = true; cb && cb(l); };
      w.onerror = () => swap();
    };
    const swap = () => {
      if (ok || !fallback) return;
      const f = fallback; fallback = null;
      try { w.terminate(); } catch {}
      start(f); sent.forEach(c => w.postMessage(c));
      eng.slow = true;
    };
    start(url);
    setTimeout(swap, 8000);
    const eng = new Engine({ post: c => { if (!ok) sent.push(c); w.postMessage(c); }, onLine: f => (cb = f) });
    eng.terminate = () => w.terminate();
    return eng;
  }
  _line(line) {
    if (line === 'readyok' && this._readyRes) { this._readyRes(); this._readyRes = null; return; }
    const j = this.job; if (!j) return;
    if (line.startsWith('info') && line.includes(' pv ') && !line.includes('lowerbound') && !line.includes('upperbound')) {
      const m = line.match(/ depth (\d+).* multipv (\d+) score (cp|mate) (-?\d+).* pv (.+)$/) || line.match(/ depth (\d+) .*score (cp|mate) (-?\d+).* pv (.+)$/);
      if (!m) return;
      let depth, mpv, kind, val, pv;
      if (m.length === 6) [, depth, mpv, kind, val, pv] = m; else { [, depth, kind, val, pv] = m; mpv = 1; }
      const sign = j.turn === 'w' ? 1 : -1;
      const ln = { depth: +depth, pv: pv.trim().split(' ') };
      if (kind === 'cp') ln.cp = sign * +val; else ln.mate = sign * +val;
      j.lines[+mpv - 1] = ln;
      if (j.onInfo && +mpv === 1) j.onInfo(j.lines.slice());
    } else if (line.startsWith('bestmove')) {
      this.job = null;
      j.resolve({ lines: j.lines.filter(Boolean), best: line.split(' ')[1] });
    }
  }
  // تحليل موقف واحد. opts: {depth, multipv, movetime, onInfo}
  analyze(fen, opts = {}) {
    const run = async () => {
      await this.ready;
      const c = new Chess(fen);
      const turn = c.turn();
      // مواقف منتهية: ما نحتاج المحرك
      if (c.isCheckmate()) return { lines: [{ mate: 0, mateWinner: turn === 'w' ? 'b' : 'w', pv: [] }], best: null };
      if (c.isDraw() || c.isStalemate()) return { lines: [{ cp: 0, pv: [] }], best: null };
      return new Promise(resolve => {
        this.job = { turn, lines: [], resolve, onInfo: opts.onInfo };
        this.t.post(`setoption name MultiPV value ${opts.multipv || 1}`);
        this.t.post(`position fen ${fen}`);
        this.t.post(opts.infinite ? 'go infinite' : opts.movetime ? `go movetime ${opts.movetime}` : `go depth ${opts.depth || 14}${opts.maxTime ? ` movetime ${opts.maxTime}` : ''}`);
      });
    };
    this.chain = this.chain.then(run, run);
    return this.chain;
  }
  stop() { if (this.job) this.t.post('stop'); }
  newGame() { this.t.post('ucinewgame'); }
  terminate() { this.worker?.terminate(); }
}

// تحليل مباراة كاملة: يرجع تقييم لكل موقف (n+1)
export async function analyzeGame(engine, sans, { depth = 14, startFen, onProgress, shouldStop } = {}) {
  const c = new Chess(startFen);
  const fens = [c.fen()];
  for (const s of sans) { if (!c.move(s)) break; fens.push(c.fen()); }
  engine.newGame();
  const evals = [];
  for (let i = 0; i < fens.length; i++) {
    if (shouldStop?.()) return null;
    const r = await engine.analyze(fens[i], { depth, multipv: 2, maxTime: 4000 });
    evals.push({ lines: r.lines.slice(0, 2).map(l => ({ cp: l.cp, mate: l.mate, mateWinner: l.mateWinner, pv: l.pv.slice(0, 10) })) });
    onProgress?.(i + 1, fens.length);
  }
  return evals;
}
