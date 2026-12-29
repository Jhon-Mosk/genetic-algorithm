import { createEngine, createSnapshot, DEFAULT_CONFIG } from '#/src/engine/index.ts';

const WARMUP_TICKS = 3000;
/** Вместе с прогревом двух миров весь замер укладывается в 30 секунд. */
const MEASURE_MS = 7000;
const SNAPSHOTS = 200;

const WORLDS = [
  { name: 'Стартовые настройки', live: {} },
  { name: 'Населённый мир: свет и минералы 300%', live: { light: 300, minerals: 300 } },
];

for (const { name, live } of WORLDS) {
  const engine = createEngine({
    ...DEFAULT_CONFIG,
    width: 400,
    height: 240,
    live: { ...DEFAULT_CONFIG.live, ...live },
  });
  const warmupStart = performance.now();
  while (engine.tick < WARMUP_TICKS) engine.step();
  const warmupSeconds = (performance.now() - warmupStart) / 1000;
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
  console.log(`\n${name}`);
  console.log(`  Прогрев до хода ${WARMUP_TICKS}: ${warmupSeconds.toFixed(1)} с`);
  console.log(`  Ходов в секунду: ${((ticks * 1000) / elapsed).toFixed(1)}`);
  console.log(`  Ботов: ${before.population} в начале замера, ${after.population} в конце`);
  console.log(`  Время writeSnapshot: ${snapshotMs.toFixed(2)} мс`);
  console.log(`  Мир на ходу ${engine.tick}: ${JSON.stringify(after)}`);
}
