// يتأكد من مواقف تمارين النهايات بالمحرك
import { nodeEngine } from './node-engine.mjs';
const eng = await nodeEngine();
for (const fen of process.argv.slice(2)) {
  const r = await eng.analyze(fen, { depth: 22, multipv: 1 });
  const l = r.lines[0];
  console.log(fen, '=>', l.mate != null ? `mate ${l.mate}` : `cp ${l.cp}`, l.pv.slice(0, 6).join(' '));
}
process.exit(0);
