import { createEngine, createSnapshot, DEFAULT_CONFIG } from '#/src/engine/index.ts';

const WARMUP_TICKS = 3000;
const MEASURE_MS = 10_000;
const SNAPSHOTS = 200;

const engine = createEngine({ ...DEFAULT_CONFIG, width: 400, height: 240 });
const warmupStart = performance.now();
while (engine.tick < WARMUP_TICKS) engine.step();
const warmupSeconds = (performance.now() - warmupStart) / 1000;
console.log(`Прогрев до хода ${engine.tick}: ${warmupSeconds.toFixed(1)} с`);
const before = engine.stats();

const start = performance.now();
let elapsed = 0;
let ticks = 0;
while (elapsed < MEASURE_MS) {
  engine.step();
  ticks++;
  elapsed = performance.now() - start;
}

const snapshot = createSnapshot(engine.config.width, engine.config.height);
const snapshotStart = performance.now();
for (let i = 0; i < SNAPSHOTS; i++) engine.writeSnapshot(snapshot);
const snapshotMs = (performance.now() - snapshotStart) / SNAPSHOTS;

const after = engine.stats();
console.log(`Ходов в секунду: ${((ticks * 1000) / elapsed).toFixed(1)}`);
console.log(`Ботов: ${before.population} в начале замера, ${after.population} в конце`);
console.log(`Время writeSnapshot: ${snapshotMs.toFixed(2)} мс`);
console.log(`Мир на ходу ${engine.tick}:`, JSON.stringify(after));
