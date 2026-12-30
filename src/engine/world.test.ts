import { describe, expect, it } from 'vitest';
import {
  CELL,
  COMMANDS,
  createEngine,
  createSnapshot,
  type Engine,
  type Intervention,
  type JournalEntry,
  type WorldConfig,
} from '#/src/engine/index.ts';
import {
  alive,
  allBots,
  BARREN,
  emptyWorld,
  run,
  seededWorld,
  snapshotOf,
  TEST_CONFIG,
  testConfig,
} from '#/src/engine/world.fixture.ts';

/** Мир, где за две тысячи ходов появляются все виды питания и сотни ботов. */
const BUSY: WorldConfig = testConfig({
  size: { width: 96, height: 64 },
  live: { light: 200, minerals: 200, mutationChance: 40 },
  rules: { commandsPerTurn: 15, startEnergy: 990, dayLength: 200 },
});

const JOURNAL: JournalEntry[] = [
  { tick: 0, action: { type: 'settings', changes: { light: 250 } } },
  { tick: 700, action: { type: 'epidemic' } },
  { tick: 900, action: { type: 'meteorite', x: 3, y: 30, radius: 9 } },
  { tick: 900, action: { type: 'settings', changes: { seaLevel: 140, mutationChance: 60 } } },
  { tick: 1500, action: { type: 'epidemic' } },
];

function play(engine: Engine, journal: readonly JournalEntry[], until: number, read?: () => void) {
  while (engine.tick < until) {
    for (const { tick, action } of journal) if (tick === engine.tick) engine.apply(action);
    read?.();
    engine.step();
  }
}

/** Контрольная сумма FNV-1a по снимку, уровню моря и полным сведениям о ботах. */
function checksum(engine: Engine): string {
  const snapshot = createSnapshot(engine.config.width, engine.config.height);
  engine.writeSnapshot(snapshot);
  let hash = 0x811c_9dc5;
  const add = (byte: number) => {
    hash = Math.imul(hash ^ byte, 0x0100_0193);
  };
  const addNumber = (value: number) => {
    for (let shift = 0; shift < 32; shift += 8) add((value >>> shift) & 255);
  };
  for (const byte of new Uint8Array(snapshot.buffer)) add(byte);
  addNumber(snapshot.seaLevel);
  for (const id of snapshot.botId) {
    if (id === 0) continue;
    const bot = engine.inspect(id);
    if (!bot) throw new Error(`Бот ${id} есть в снимке, но не найден`);
    for (const gene of bot.genome) add(gene);
    add(bot.pointer);
    // В снимке они обрезаны до 65 535
    addNumber(bot.energy);
    addNumber(bot.minerals);
  }
  return (hash >>> 0).toString(16);
}

describe('начало и повторное заселение', () => {
  it('один бот с фотосинтезом и заданными свойствами', () => {
    const world = seededWorld({ elevation: 128 });
    expect(alive(world, 1)).toEqual({
      id: 1,
      x: 8,
      y: 8,
      direction: 0,
      energy: 500,
      minerals: 0,
      age: 0,
      family: 1,
      health: 0,
      diet: [0, 0, 0, 0],
      genome: new Uint8Array(64).fill(COMMANDS.photosynthesize),
      pointer: 0,
    });
    const cell = 8 * 16 + 8;
    const color = snapshotOf(world).familyColor.subarray(cell * 4, cell * 4 + 4);
    expect([...color]).toEqual([128, 128, 128, 255]);
    expect(world.stats()).toMatchObject({ population: 1, families: 1, remains: 0, sick: 0 });
  });

  it('встаёт в самую светлую клетку, даже если она дальше от центра', () => {
    const world = seededWorld({ elevation: (x, y) => (x === 0 && y === 1 ? 128 : 150) });
    expect(alive(world, 1)).toMatchObject({ x: 0, y: 1 });
  });

  it('из равных берёт ближайшую к центру, потом с меньшим индексом', () => {
    const spots = (list: number[][]) => (x: number, y: number) =>
      list.some(([a, b]) => a === x && b === y) ? 128 : BARREN;
    const near = seededWorld({
      elevation: spots([
        [1, 8],
        [11, 8],
        [8, 1],
      ]),
    });
    expect(alive(near, 1)).toMatchObject({ x: 11, y: 8 });
    const equal = seededWorld({
      elevation: spots([
        [10, 8],
        [8, 10],
        [8, 6],
        [6, 8],
      ]),
    });
    expect(alive(equal, 1)).toMatchObject({ x: 8, y: 6 });
  });

  it('выбирает самый большой освещённый участок, а не ближний островок', () => {
    // Островок из одной светлой клетки в центре, участок из трёх потусклее через край карты
    const land = [
      [15, 2],
      [0, 3],
      [1, 3],
    ];
    const world = seededWorld({
      elevation: (x, y) => {
        if (x === 8 && y === 8) return 128;
        if (land.some(([a, b]) => a === x && b === y)) return x === 0 ? 140 : 150;
        return BARREN;
      },
    });
    expect(alive(world, 1)).toMatchObject({ x: 0, y: 3 });
  });

  it('верхний и нижний край карты участок не соединяют', () => {
    const land = [
      [3, 0],
      [3, 15],
      [3, 14],
      [12, 7],
      [12, 8],
      [12, 9],
    ];
    const world = seededWorld({
      elevation: (x, y) => (land.some(([a, b]) => a === x && b === y) ? 128 : BARREN),
    });
    expect(alive(world, 1)).toMatchObject({ x: 12, y: 8 });
  });

  it('без суши со светом встаёт в центр', () => {
    expect(alive(seededWorld({ elevation: 0 }), 1)).toMatchObject({ x: 8, y: 8 });
    expect(alive(seededWorld({ elevation: BARREN }), 1)).toMatchObject({ x: 8, y: 8 });
  });

  it('повторное: только в пустой мир, новые номера, останки в клетке исчезают', () => {
    const world = seededWorld();
    expect(world.apply({ type: 'reseed' })).toBe(false);
    expect(world.journal).toEqual([]);
    world.clear();
    world.placeRemains(8, 8, 50);
    world.placeRemains(3, 3, 50);
    expect(world.apply({ type: 'reseed' })).toBe(true);
    expect(allBots(world)).toMatchObject([{ id: 2, family: 2, x: 8, y: 8, energy: 500 }]);
    expect(world.stats()).toMatchObject({ population: 1, remains: 1 });
    expect(world.journal).toEqual([{ tick: 0, action: { type: 'reseed' } }]);
  });
});

describe('снимок и сведения', () => {
  it('совпадают между собой, пустые клетки и поля нулевые', () => {
    const world = emptyWorld();
    const id = world.placeBot({ x: 2, y: 3, direction: 5, energy: 70_000, minerals: 80_000 });
    world.placeRemains(4, 4, 90_000);
    const snapshot = createSnapshot(16, 16);
    // Мусор от прошлого кадра должен исчезнуть
    new Uint8Array(snapshot.buffer).fill(77);
    world.writeSnapshot(snapshot);
    const cell = 3 * 16 + 2;
    expect(snapshot.botId[cell]).toBe(id);
    expect(snapshot.cell[cell]).toBe(CELL.bot);
    expect(snapshot.direction[cell]).toBe(5);
    expect(snapshot.energy[cell]).toBe(65_535);
    expect(snapshot.minerals[cell]).toBe(65_535);
    expect(alive(world, id)).toMatchObject({ energy: 70_000, minerals: 80_000 });
    const remains = 4 * 16 + 4;
    expect(snapshot.cell[remains]).toBe(CELL.remains);
    expect(snapshot.energy[remains]).toBe(65_535);
    expect(snapshot.botId.reduce((a, b) => a + b)).toBe(id);
    expect(snapshot.cell.reduce((a, b) => a + b)).toBe(CELL.bot + CELL.remains);
    expect(snapshot.stats).toEqual(world.stats());
  });

  it('снимок другого размера отвергается', () => {
    expect(() => emptyWorld().writeSnapshot(createSnapshot(16, 17))).toThrow(RangeError);
  });

  it('питание: доли 0–255, при равенстве источник с меньшим номером', () => {
    const world = emptyWorld({ elevation: 128, turnCost: 0 });
    // Свет 12, потом 3 минерала по 4 энергии
    const genome = [COMMANDS.photosynthesize, COMMANDS.digestMinerals];
    const id = world.placeBot({ x: 8, y: 5, minerals: 3, genome });
    world.placeBot({ x: 1, y: 1, genome: Array(64).fill(COMMANDS.look) });
    run(world, 2);
    expect(alive(world, id).diet).toEqual([127, 127, 0, 0]);
    expect(world.stats().byDiet).toEqual([1, 0, 0, 0]);
  });

  it('inspect отдаёт копию и null для неизвестного номера', () => {
    const world = seededWorld();
    alive(world, 1).genome.fill(0);
    expect(alive(world, 1).genome[0]).toBe(COMMANDS.photosynthesize);
    expect(world.inspect(0)).toBeNull();
    expect(world.inspect(99)).toBeNull();
  });
});

describe('проверка входных данных', () => {
  it('настройки вне пределов: RangeError', () => {
    const broken: WorldConfig[] = [
      { ...TEST_CONFIG, seed: -1 },
      { ...TEST_CONFIG, seed: 2 ** 32 },
      { ...TEST_CONFIG, width: 15 },
      { ...TEST_CONFIG, height: 1025 },
      { ...TEST_CONFIG, turnCost: 1.5 },
      { ...TEST_CONFIG, turnCost: Number.NaN },
      testConfig({ live: { seaLevel: 256 } }),
      testConfig({ rules: { eatCost: -1 } }),
      testConfig({ rules: { eatCost: 0.5 } }),
      testConfig({ rules: { dayLength: 0 } }),
      testConfig({ rules: { lightRange: 0 } }),
      testConfig({ rules: { mineralRange: 0 } }),
      testConfig({ rules: { armorCost: 0 } }),
      testConfig({ rules: { startEnergy: 0 } }),
      testConfig({ rules: { epidemicStart: 0 } }),
    ];
    for (const config of broken) expect(() => createEngine(config)).toThrow(RangeError);
    expect(() => createEngine(broken[2])).toThrow('width: нужно целое число от 16 до 1024');
    expect(() => createEngine(testConfig({ rules: { eatCost: 0 } }))).not.toThrow();
  });

  it('у каждого правила есть верхний предел: у долей 100, у остальных миллион', () => {
    const percents = ['attackShare', 'giveShare', 'nightLight', 'infectionChance', 'meteoriteRim'];
    for (const name of Object.keys(TEST_CONFIG.rules)) {
      const max = percents.includes(name) ? 100 : 1_000_000;
      const create = (value: number) => () =>
        createEngine(testConfig({ rules: { [name]: value } }));
      expect(create(max), name).not.toThrow();
      expect(create(max + 1), name).toThrow(RangeError);
    }
  });

  it('недопустимое вмешательство: RangeError, мир и журнал прежние', () => {
    const engine = createEngine(TEST_CONFIG);
    const before = checksum(engine);
    const broken = [
      { type: 'settings', changes: { light: 301 } },
      { type: 'settings', changes: { seaLevel: 100, minerals: -1 } },
      { type: 'settings', changes: { turnCost: 1 } },
      { type: 'settings', changes: { toString: 1 } },
      { type: 'meteorite', x: 16, y: 0, radius: 5 },
      { type: 'meteorite', x: 0, y: -1, radius: 5 },
      { type: 'meteorite', x: 0.5, y: 0, radius: 5 },
      { type: 'meteorite', x: 0, y: 0, radius: 61 },
      { type: 'flood' },
    ] as Intervention[];
    for (const action of broken) expect(() => engine.apply(action)).toThrow(RangeError);
    expect(engine.journal).toEqual([]);
    expect(checksum(engine)).toBe(before);
    const snapshot = createSnapshot(16, 16);
    engine.writeSnapshot(snapshot);
    expect(snapshot.seaLevel).toBe(128);
  });

  it('действовать не на что: false и без записи в журнал', () => {
    const world = emptyWorld();
    expect(world.apply({ type: 'settings', changes: {} })).toBe(false);
    expect(world.apply({ type: 'epidemic' })).toBe(false);
    expect(world.journal).toEqual([]);
  });

  it('движок не зависит от объектов, которые ему передали', () => {
    const config = structuredClone(TEST_CONFIG);
    const engine = createEngine(config);
    config.rules.eatCost = 77;
    expect(engine.config).toEqual(TEST_CONFIG);
    const changes = { light: 50 };
    engine.apply({ type: 'settings', changes });
    changes.light = 60;
    expect(engine.journal).toEqual([
      { tick: 0, action: { type: 'settings', changes: { light: 50 } } },
    ]);
    expect(engine.config.live.light).toBe(100);
  });
});

describe('журнал', () => {
  const ACTIONS: Intervention[] = [
    { type: 'settings', changes: { seaLevel: 100 } },
    { type: 'meteorite', x: 1, y: 1, radius: 2 },
    { type: 'epidemic' },
  ];

  it('записи заморожены на всю глубину', () => {
    const engine = createEngine(TEST_CONFIG);
    for (const action of ACTIONS) expect(engine.apply(action)).toBe(true);
    const world = emptyWorld();
    world.apply({ type: 'reseed' });
    for (const entry of [...engine.journal, ...world.journal]) {
      expect(Object.isFrozen(entry), entry.action.type).toBe(true);
      expect(Object.isFrozen(entry.action), entry.action.type).toBe(true);
      if (entry.action.type === 'settings')
        expect(Object.isFrozen(entry.action.changes)).toBe(true);
    }
  });

  it('снаружи не дописать и не стереть, движок дописывает и дальше', () => {
    const engine = createEngine(TEST_CONFIG);
    const stolen = () => engine.journal as JournalEntry[];
    expect(() => stolen().push({ tick: 0, action: { type: 'reseed' } })).toThrow(TypeError);
    engine.apply(ACTIONS[0]);
    expect(() => stolen().push({ tick: 0, action: { type: 'reseed' } })).toThrow(TypeError);
    expect(() => stolen().pop()).toThrow(TypeError);
    engine.apply(ACTIONS[1]);
    expect(engine.journal.map((entry) => entry.action)).toEqual(ACTIONS.slice(0, 2));
  });
});

describe('история мира', () => {
  it('сравнение миров замечает уровень моря и запасы сверх 65 535', () => {
    const sum = (seaLevel: number, energy: number, minerals: number) => {
      const world = emptyWorld({ live: { seaLevel } });
      world.placeBot({ x: 5, y: 5, energy, minerals });
      return checksum(world);
    };
    const base = sum(128, 70_000, 70_000);
    expect(sum(128, 70_000, 70_000)).toBe(base);
    expect(sum(129, 70_000, 70_000)).not.toBe(base);
    expect(sum(128, 70_001, 70_000)).not.toBe(base);
    expect(sum(128, 70_000, 70_001)).not.toBe(base);
  });

  it('одинакова при одном seed и журнале, чтение её не меняет, журнал её повторяет', () => {
    const first = createEngine(BUSY);
    const second = createEngine(BUSY);
    play(first, JOURNAL, 2000);
    const snapshot = createSnapshot(BUSY.width, BUSY.height);
    play(second, JOURNAL, 2000, () => {
      second.writeSnapshot(snapshot);
      second.stats();
      second.inspect(snapshot.botId.find((id) => id > 0) ?? 0);
    });
    const replay = createEngine(first.config);
    play(replay, structuredClone(first.journal), 2000);

    expect(first.journal).toEqual(JOURNAL);
    expect(first.stats().population).toBeGreaterThan(100);
    expect(second.stats()).toEqual(first.stats());
    expect(checksum(second)).toBe(checksum(first));
    expect(checksum(replay)).toBe(checksum(first));
  });

  it('разная при разных seed', () => {
    const first = createEngine(BUSY);
    const second = createEngine({ ...BUSY, seed: 8 });
    expect(checksum(first)).not.toBe(checksum(second));
  });

  it('номера ботов и семей не ломаются после 2^32', () => {
    const world = emptyWorld();
    const { state } = world as unknown as { state: { lastBotId: number; lastFamilyId: number } };
    state.lastBotId = 2 ** 32 - 2;
    state.lastFamilyId = 2 ** 32 - 2;
    const expected = [2 ** 32 - 1, 2 ** 32, 2 ** 32 + 1];

    expect([2, 6, 10].map((x) => world.placeBot({ x, y: 5 }))).toEqual(expected);
    world.step();

    expect(allBots(world).map((bot) => bot.id)).toEqual(expected);
    expect(allBots(world).map((bot) => bot.family)).toEqual(expected);
    const { botId, family } = snapshotOf(world);
    expect([...botId].filter((id) => id > 0)).toEqual(expected);
    expect([...family].filter((id) => id > 0)).toEqual(expected);
  });

  it('контрольная сумма: правила не изменились случайно', () => {
    // Сумма меняется, только если намеренно поменяли правила или порядок случайных чисел
    const engine = createEngine(BUSY);
    play(engine, JOURNAL, 2000);
    expect(checksum(engine)).toBe('e0bdba6b');
  });

  it('на каждом 100-м ходу боты, клетки и семьи сходятся', () => {
    const world = seededWorld({ ...BUSY, size: BUSY, elevation: (x) => 70 + ((x * 37) % 96) });
    const engines: Engine[] = [world, createEngine(BUSY), createEngine({ ...BUSY, seed: 21 })];
    const seen = { population: 0, sick: 0, eaters: 0 };
    for (const engine of engines) {
      const snapshot = createSnapshot(BUSY.width, BUSY.height);
      while (engine.tick < 2000) {
        play(engine, JOURNAL, engine.tick + 100);
        engine.writeSnapshot(snapshot);
        const { stats } = snapshot;
        expect(stats).toEqual(engine.stats());
        const ids = new Set<number>();
        const families = new Set<number>();
        const counts = { remains: 0, sick: 0 };
        for (const [cell, content] of snapshot.cell.entries()) {
          const id = snapshot.botId[cell];
          if (content !== CELL.bot) {
            if (id !== 0) throw new Error(`Номер бота в клетке ${cell} без бота`);
            if (content === CELL.remains) counts.remains++;
            continue;
          }
          const bot = engine.inspect(id);
          if (!bot || bot.y * BUSY.width + bot.x !== cell) throw new Error(`Бот ${id} потерян`);
          if (bot.energy <= 0) throw new Error(`Бот ${id} живёт с энергией ${bot.energy}`);
          if (bot.minerals < 0 || bot.minerals > BUSY.rules.maxMinerals) {
            throw new Error(`У бота ${id} минералов ${bot.minerals}`);
          }
          if (!Number.isInteger(bot.energy) || !Number.isInteger(bot.minerals)) {
            throw new Error(`У бота ${id} дробные запасы`);
          }
          if (bot.genome.some((gene) => gene > 63)) throw new Error(`Геном бота ${id} испорчен`);
          ids.add(id);
          families.add(bot.family);
          if (bot.health === 1) counts.sick++;
        }
        expect(ids.size).toBe(stats.population);
        expect(families.size).toBe(stats.families);
        expect(counts).toEqual({ remains: stats.remains, sick: stats.sick });
        seen.population = Math.max(seen.population, stats.population);
        seen.sick = Math.max(seen.sick, stats.sick);
        seen.eaters = Math.max(seen.eaters, stats.byDiet[3]);
      }
    }
    // Иначе проверка ничего не доказывает
    expect(seen.population).toBeGreaterThan(500);
    expect(seen.sick).toBeGreaterThan(0);
    expect(seen.eaters).toBeGreaterThan(0);
  });
});
