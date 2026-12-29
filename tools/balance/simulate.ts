import {
  CELL,
  createEngine,
  createSnapshot,
  type Engine,
  HEALTH,
  type Intervention,
  LIMITS,
  type Snapshot,
  type WorldConfig,
  type WorldStats,
} from '#/src/engine/index.ts';
import type { Action, Scheduled } from '#/tools/balance/args.ts';

export const SAMPLE_EVERY = 500;
/** Болезнь длится десятки ходов: при таком шаге заболевшие не теряются. */
const SICK_CHECK_EVERY = 5;

export interface Job {
  config: WorldConfig;
  ticks: number;
  interventions: Scheduled[];
}

export interface Sample extends WorldStats {
  tick: number;
}

export interface EpidemicResult {
  tick: number;
  /** Ботов в мире в момент начала. */
  population: number;
  /** Сколько разных ботов успело поболеть, включая родившихся позже начала. */
  infected: number;
}

export interface MeteoriteResult {
  tick: number;
  x: number;
  y: number;
  before: number;
  after: number;
}

export interface WorldResult {
  map: number;
  ticks: number;
  /** Каждые SAMPLE_EVERY ходов и последний ход. */
  samples: Sample[];
  epidemics: EpidemicResult[];
  meteorites: MeteoriteResult[];
  /** Скорость самих ходов, без замеров. */
  ticksPerSecond: number;
}

/** Центр клетки с наибольшим числом ботов в круге радиуса radius (грубая сетка). */
function densestPoint(snapshot: Snapshot, radius: number): { x: number; y: number } {
  const { width, height, cell } = snapshot;
  const step = 10;
  let best = { x: 0, y: 0 };
  let bestCount = -1;
  for (let y = Math.floor(step / 2); y < height; y += step) {
    for (let x = Math.floor(step / 2); x < width; x += step) {
      let count = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        const row = y + dy;
        if (row < 0 || row >= height) continue;
        const half = Math.floor(Math.sqrt(radius * radius - dy * dy));
        for (let dx = -half; dx <= half; dx++) {
          if (cell[row * width + ((x + dx + width) % width)] === CELL.bot) count++;
        }
      }
      if (count > bestCount) {
        bestCount = count;
        best = { x, y };
      }
    }
  }
  return best;
}

function resolve(engine: Engine, snapshot: Snapshot, action: Action): Intervention {
  if (action.type !== 'meteorite-max') return action;
  const radius = LIMITS.meteoriteRadius.max;
  engine.writeSnapshot(snapshot);
  return { type: 'meteorite', radius, ...densestPoint(snapshot, radius) };
}

export function simulate({ config, ticks, interventions }: Job): WorldResult {
  const engine = createEngine(config);
  const snapshot = createSnapshot(config.width, config.height);
  const samples: Sample[] = [];
  const epidemics: EpidemicResult[] = [];
  const meteorites: MeteoriteResult[] = [];
  const sickIds = new Set<number>();
  let epidemic: EpidemicResult | undefined;
  let next = 0;
  let stepTime = 0;
  let stepped = 0;

  const trackSick = () => {
    if (!epidemic) return;
    engine.writeSnapshot(snapshot);
    for (let i = 0; i < snapshot.health.length; i++) {
      if (snapshot.health[i] === HEALTH.sick) sickIds.add(snapshot.botId[i]);
    }
    epidemic.infected = sickIds.size;
    if (snapshot.stats.sick === 0) epidemic = undefined;
  };

  while (true) {
    while (next < interventions.length && interventions[next].tick <= engine.tick) {
      const action = resolve(engine, snapshot, interventions[next++].action);
      const before = engine.stats().population;
      if (!engine.apply(action)) continue;
      if (action.type === 'epidemic') {
        epidemic = { tick: engine.tick, population: before, infected: 0 };
        epidemics.push(epidemic);
        sickIds.clear();
        trackSick();
      } else if (action.type === 'meteorite') {
        const after = engine.stats().population;
        meteorites.push({ tick: engine.tick, x: action.x, y: action.y, before, after });
      }
    }
    if (engine.tick % SAMPLE_EVERY === 0 || engine.tick === ticks) {
      samples.push({ tick: engine.tick, ...engine.stats() });
    }
    if (engine.tick >= ticks) break;

    // Ходы считаем пачкой до ближайшего события, чтобы время замеров не входило в скорость
    let stop = Math.min(ticks, (Math.floor(engine.tick / SAMPLE_EVERY) + 1) * SAMPLE_EVERY);
    if (next < interventions.length) stop = Math.min(stop, interventions[next].tick);
    if (epidemic) stop = Math.min(stop, engine.tick + SICK_CHECK_EVERY);
    const count = stop - engine.tick;
    const start = performance.now();
    for (let i = 0; i < count; i++) engine.step();
    stepTime += performance.now() - start;
    stepped += count;
    trackSick();
  }

  return {
    map: config.seed,
    ticks,
    samples,
    epidemics,
    meteorites,
    ticksPerSecond: stepTime > 0 ? (stepped * 1000) / stepTime : 0,
  };
}
