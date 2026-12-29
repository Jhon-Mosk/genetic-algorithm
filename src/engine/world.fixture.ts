import type { LiveSettings, Rules, WorldConfig } from '#/src/engine/config.ts';
import type { BotDetails } from '#/src/engine/engine.ts';
import { createSnapshot, type Snapshot } from '#/src/engine/snapshot.ts';
import { World } from '#/src/engine/world.ts';

/** Настройки тестов записаны явно: стартовые числа игры меняются при подборе баланса. */
export const TEST_CONFIG: WorldConfig = {
  seed: 7,
  width: 16,
  height: 16,
  turnCost: 3,
  live: { light: 100, minerals: 100, seaLevel: 128, mutationChance: 0 },
  rules: {
    startEnergy: 500,
    commandsPerTurn: 1,
    maxMinerals: 999,
    lightMax: 12,
    lightRange: 60,
    dayLength: 400,
    nightLight: 30,
    mineralMax: 3,
    mineralRange: 30,
    mineralEnergy: 4,
    digestPortion: 100,
    divideThreshold: 999,
    divideCost: 150,
    eatCost: 4,
    attackGain: 100,
    attackShare: 50,
    armorCost: 2,
    genomeAttackCost: 10,
    giveShare: 25,
    remainsEnergy: 100,
    remainsDecay: 1,
    familyDistance: 10,
    familyColorShift: 30,
    epidemicStart: 1,
    sickTurns: 60,
    sickCost: 6,
    infectionDistance: 8,
    infectionChance: 20,
    meteoriteRim: 25,
  },
};

/** Высокая суша: ни света, ни минералов. */
export const BARREN = 255;

export interface TestWorldOptions {
  rules?: Partial<Rules>;
  live?: Partial<LiveSettings>;
  size?: { width: number; height: number };
  turnCost?: number;
  /** Высота всех клеток или отдельно каждой. */
  elevation?: number | ((x: number, y: number) => number);
}

export function testConfig({ rules, live, size, turnCost }: TestWorldOptions = {}): WorldConfig {
  return {
    ...TEST_CONFIG,
    ...size,
    turnCost: turnCost ?? TEST_CONFIG.turnCost,
    live: { ...TEST_CONFIG.live, ...live },
    rules: { ...TEST_CONFIG.rules, ...rules },
  };
}

/** Мир с заданным рельефом, где первый бот на своём месте. */
export function seededWorld(options: TestWorldOptions = {}): World {
  const config = testConfig(options);
  const { elevation = BARREN } = options;
  const { width, height } = config;
  const heights = Uint8Array.from({ length: width * height }, (_, cell) =>
    typeof elevation === 'number' ? elevation : elevation(cell % width, Math.floor(cell / width)),
  );
  return new World(config, heights);
}

/** То же, но пустой: ботов расставляет тест. */
export function emptyWorld(options: TestWorldOptions = {}): World {
  const world = seededWorld(options);
  world.clear();
  return world;
}

export function snapshotOf(world: World): Snapshot {
  const snapshot = createSnapshot(world.config.width, world.config.height);
  world.writeSnapshot(snapshot);
  return snapshot;
}

/** Бот, который обязан быть жив. */
export function alive(world: World, id: number): BotDetails {
  const bot = world.inspect(id);
  if (!bot) throw new Error(`Бот ${id} погиб`);
  return bot;
}

/** Все живые боты по порядку номеров. */
export function allBots(world: World): BotDetails[] {
  return [...snapshotOf(world).botId]
    .filter((id) => id > 0)
    .sort((a, b) => a - b)
    .map((id) => alive(world, id));
}

export function run(world: World, ticks: number) {
  for (let i = 0; i < ticks; i++) world.step();
}
