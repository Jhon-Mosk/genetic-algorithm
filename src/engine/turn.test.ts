import { describe, expect, it } from 'vitest';
import { CELL, COMMANDS, HEALTH } from '#/src/engine/index.ts';
import {
  alive,
  allBots,
  BARREN,
  emptyWorld,
  run,
  snapshotOf,
  type TestWorldOptions,
} from '#/src/engine/world.fixture.ts';
import type { BotSetup, World } from '#/src/engine/world.ts';

const RIGHT = 2;
/** Гены p + 2 … p + 6 разные: по указателю виден код перехода. */
const jumps = (command: number, parameter: number) => [command, parameter, 12, 13, 14, 15, 16];
const jumpedBy = (code: number) => 10 + code;
const cellOf = (world: World, x: number, y: number) =>
  snapshotOf(world).cell[y * world.config.width + x];

/** Бот в клетке 5, 5 с командой, направленной вправо. */
const actor = (command: number, setup: Partial<BotSetup> = {}): BotSetup => ({
  x: 5,
  y: 5,
  genome: jumps(command, RIGHT),
  ...setup,
});
/** Сосед справа, который ничего не делает. */
const neighbor = (setup: Partial<BotSetup> = {}): BotSetup => ({
  x: 6,
  y: 5,
  genome: [COMMANDS.look],
  ...setup,
});

describe('ход мира', () => {
  it('боты ходят в порядке номеров', () => {
    const world = emptyWorld();
    const first = world.placeBot({ x: 7, y: 5, genome: [COMMANDS.move, 6] });
    const second = world.placeBot({ x: 5, y: 5, genome: [COMMANDS.move, RIGHT] });
    world.step();
    expect(alive(world, first).x).toBe(6);
    expect(alive(world, second).x).toBe(5);
  });

  it('убитый до своей очереди не ходит', () => {
    const world = emptyWorld();
    world.placeBot(actor(COMMANDS.eat));
    const prey = world.placeBot(neighbor({ genome: [COMMANDS.move, RIGHT] }));
    world.step();
    expect(world.inspect(prey)).toBeNull();
    expect(world.stats()).toMatchObject({ population: 1, remains: 0, families: 1 });
  });

  it('новорождённый начинает ходить со следующего хода', () => {
    const world = emptyWorld();
    world.placeBot({ x: 5, y: 5, genome: [COMMANDS.divide] });
    world.step();
    const [, child] = allBots(world);
    expect(child).toMatchObject({ age: 0, energy: 175, pointer: 0 });
    world.step();
    expect(alive(world, child.id).age).toBe(1);
  });

  describe('новорождённый занял место бота, убитого в этом же ходу до его очереди', () => {
    /** Первый съедает третьего, потом второй делится: потомку достаётся место третьего. */
    function replaceVictim(sick: boolean) {
      const world = emptyWorld({ rules: { infectionChance: 0 } });
      const hunter = world.placeBot(actor(COMMANDS.eat));
      const parent = world.placeBot({ x: 10, y: 10, genome: [COMMANDS.divide] });
      const victim = world.placeBot(neighbor());
      if (sick) for (let i = 0; i < 3; i++) world.apply({ type: 'epidemic' });
      expect(world.stats().sick).toBe(sick ? 3 : 0);
      world.step();
      expect(world.inspect(victim)).toBeNull();
      const bots = allBots(world);
      expect(bots.map((bot) => bot.id)).toEqual([hunter, parent, victim + 1]);
      return { world, child: bots[2] };
    }

    it('в этом ходу он не ходит, в следующем ходит один раз', () => {
      const { world, child } = replaceVictim(false);
      expect(child).toMatchObject({ age: 0, energy: 175, pointer: 0 });
      world.step();
      expect(alive(world, child.id).age).toBe(1);
    });

    it('болезнь убитого ему не достаётся, больных на одного меньше', () => {
      const { world, child } = replaceVictim(true);
      expect(child.health).toBe(HEALTH.healthy);
      expect(world.stats()).toMatchObject({ population: 3, sick: 2 });
    });
  });

  it('останки теряют remainsDecay за ход и на нуле исчезают', () => {
    const world = emptyWorld({ rules: { remainsDecay: 4 } });
    world.placeRemains(3, 3, 9);
    world.step();
    expect(snapshotOf(world).energy[3 * 16 + 3]).toBe(5);
    world.step();
    expect(world.stats().remains).toBe(1);
    world.step();
    expect(world.stats().remains).toBe(0);
    expect(cellOf(world, 3, 3)).toBe(CELL.empty);
  });

  it('tick растёт на 1', () => {
    const world = emptyWorld();
    run(world, 3);
    expect(world.tick).toBe(3);
  });
});

describe('ход бота', () => {
  it('выполняет до commandsPerTurn команд', () => {
    const world = emptyWorld({ rules: { commandsPerTurn: 3 } });
    const id = world.placeBot({ x: 5, y: 5, genome: Array(20).fill(1) });
    world.step();
    expect(alive(world, id).pointer).toBe(3);
  });

  it('каждая завершающая команда прерывает ход, остальные нет', () => {
    const ending = ['move', 'photosynthesize', 'digestMinerals', 'eat', 'divide', 'attackGenome'];
    for (const [name, code] of Object.entries(COMMANDS)) {
      const world = emptyWorld({ rules: { commandsPerTurn: 2 } });
      // Любой переход ведёт на ген 20, там поворот на 1
      const genome = Array(64).fill(COMMANDS.look);
      genome.fill(20, 1, 7);
      genome[0] = code;
      const next = { photosynthesize: 1, digestMinerals: 1, divide: 1, mutate: 1, attackGenome: 1 };
      const at = name === 'turn' ? 2 : name in next ? 1 : 20;
      genome[at] = COMMANDS.turn;
      genome[at + 1] = 1;
      const id = world.placeBot({ x: 5, y: 5, genome });
      world.step();
      const turned = name === 'turn' ? 20 % 8 : 0;
      expect(alive(world, id).direction, name).toBe(ending.includes(name) ? 0 : turned + 1);
    }
  });

  it('платит turnCost, взрослеет и копит минералы', () => {
    const world = emptyWorld({ elevation: 127 });
    const id = world.placeBot({ x: 5, y: 5 });
    world.step();
    expect(alive(world, id)).toMatchObject({ energy: 497, age: 1, minerals: 3 });
  });

  it('умирает, когда энергия кончилась, на его месте останки', () => {
    const world = emptyWorld();
    const id = world.placeBot({ x: 5, y: 5, energy: 4 });
    world.step();
    expect(alive(world, id).energy).toBe(1);
    world.step();
    expect(world.inspect(id)).toBeNull();
    const snapshot = snapshotOf(world);
    expect(snapshot.cell[5 * 16 + 5]).toBe(CELL.remains);
    expect(snapshot.energy[5 * 16 + 5]).toBe(99);
    expect(world.stats()).toMatchObject({ population: 0, families: 0, remains: 1 });
  });

  it('умирает сразу, если энергию истратила команда', () => {
    // Мимо: укус стоит 4, цена хода 0
    const world = emptyWorld({ turnCost: 0 });
    const id = world.placeBot(actor(COMMANDS.eat, { energy: 4 }));
    world.step();
    expect(world.inspect(id)).toBeNull();
    expect(cellOf(world, 5, 5)).toBe(CELL.remains);
  });

  it('команды не продолжаются без энергии', () => {
    const world = emptyWorld({ rules: { commandsPerTurn: 2, giveShare: 100 } });
    const genome = [...jumps(COMMANDS.give, RIGHT)];
    genome[15] = COMMANDS.attackGenome;
    const id = world.placeBot({ x: 5, y: 5, energy: 50, direction: 0, genome });
    const other = world.placeBot(neighbor());
    world.step();
    expect(world.inspect(id)).toBeNull();
    expect(alive(world, other).energy).toBe(500 + 50 - 3);
  });

  it('делится сам только при энергии больше divideThreshold', () => {
    const world = emptyWorld({ turnCost: 0 });
    world.placeBot({ x: 5, y: 5, energy: 999 });
    world.step();
    expect(world.stats().population).toBe(1);

    const rich = emptyWorld({ turnCost: 0 });
    rich.placeBot({ x: 5, y: 5, energy: 1000 });
    rich.step();
    expect(allBots(rich).map((bot) => bot.energy)).toEqual([425, 425]);
  });

  it('может поделиться дважды: командой и от избытка энергии', () => {
    const world = emptyWorld();
    world.placeBot({ x: 5, y: 5, energy: 4000, genome: [COMMANDS.divide] });
    world.step();
    expect(allBots(world).map((bot) => bot.energy)).toEqual([885, 1925, 887]);
  });
});

describe('команды без цели', () => {
  function runOne(setup: Partial<BotSetup>, options: TestWorldOptions = {}) {
    const world = emptyWorld({ turnCost: 0, ...options });
    const id = world.placeBot({ x: 8, y: 5, ...setup });
    world.step();
    return alive(world, id);
  }

  it('turn поворачивает на параметр по модулю 8, указатель +2', () => {
    const bot = runOne({ direction: 5, genome: [COMMANDS.turn, 60] });
    expect(bot).toMatchObject({ direction: (5 + 60) % 8, pointer: 2 });
  });

  it('photosynthesize даёт энергию света, указатель +1', () => {
    const bot = runOne({ genome: [COMMANDS.photosynthesize] }, { elevation: 128 });
    expect(bot).toMatchObject({ energy: 512, pointer: 1, diet: [255, 0, 0, 0] });
  });

  it('digestMinerals перерабатывает не больше digestPortion, указатель +1', () => {
    const genome = [COMMANDS.digestMinerals];
    const options = { rules: { digestPortion: 40 } };
    const full = runOne({ minerals: 100, genome }, options);
    expect(full).toMatchObject({ energy: 660, minerals: 60, pointer: 1, diet: [0, 255, 0, 0] });
    const last = runOne({ minerals: 7, genome }, options);
    expect(last).toMatchObject({ energy: 528, minerals: 0 });
  });

  it('checkElevation сравнивает высоту с 256 * параметр / 64', () => {
    const genome = jumps(COMMANDS.checkElevation, 10);
    expect(runOne({ genome }, { elevation: 39 }).pointer).toBe(jumpedBy(2));
    expect(runOne({ genome }, { elevation: 40 }).pointer).toBe(jumpedBy(3));
  });

  it('checkEnergy сравнивает энергию с 1000 * параметр / 64, округляя вниз', () => {
    // 1000 * 10 / 64 = 156,25
    const genome = jumps(COMMANDS.checkEnergy, 10);
    expect(runOne({ energy: 155, genome }).pointer).toBe(jumpedBy(2));
    expect(runOne({ energy: 156, genome }).pointer).toBe(jumpedBy(3));
  });

  it('checkMinerals сравнивает минералы с 1000 * параметр / 64, округляя вниз', () => {
    const genome = jumps(COMMANDS.checkMinerals, 10);
    expect(runOne({ minerals: 155, genome }).pointer).toBe(jumpedBy(2));
    expect(runOne({ minerals: 156, genome }).pointer).toBe(jumpedBy(3));
  });

  it('mutate меняет не больше одного своего гена, указатель +1, семья прежняя', () => {
    let changed = 0;
    for (let i = 0; i < 20; i++) {
      const world = emptyWorld({ rules: { familyDistance: 0 } });
      // Разные номера ходов дают разные случайные числа
      const id = world.placeBot({
        x: 8,
        y: 5,
        energy: 900,
        genome: Array(64).fill(COMMANDS.mutate),
      });
      const { family } = alive(world, id);
      for (let turn = 0; turn < i; turn++) world.step();
      const before = alive(world, id);
      world.step();
      const after = alive(world, id);
      const difference = after.genome.filter((gene, k) => gene !== before.genome[k]).length;
      expect(difference).toBeLessThanOrEqual(1);
      changed += difference;
      if (i === 0) expect(after.pointer).toBe(1);
      expect(after.family).toBe(family);
    }
    expect(changed).toBeGreaterThan(10);
  });

  it('divide делит, указатель +1', () => {
    expect(runOne({ genome: [COMMANDS.divide] })).toMatchObject({ energy: 175, pointer: 1 });
  });

  it('любое другое число сдвигает указатель на себя', () => {
    const codes = new Set<number>(Object.values(COMMANDS));
    for (let gene = 0; gene < 64; gene++) {
      if (codes.has(gene)) continue;
      const bot = runOne({ genome: [gene] });
      expect(bot, `ген ${gene}`).toMatchObject({ pointer: gene, energy: 500, x: 8, y: 5 });
    }
  });

  it('параметр и переход читаются по кругу через конец генома', () => {
    const genome = Array(64).fill(0);
    genome[0] = 63;
    genome[63] = COMMANDS.look;
    genome[1] = 9;
    // Параметр: ген 0 = 63, направление 7. Пусто: переход по гену 1
    const bot = runOne({ genome }, { rules: { commandsPerTurn: 2 } });
    expect(bot.pointer).toBe((63 + 9) % 64);
  });
});

describe('checkSurroundings', () => {
  const genome = [COMMANDS.checkSurroundings, 21, 22];

  it('рядом есть пустая клетка: код 2', () => {
    const world = emptyWorld();
    const id = world.placeBot({ x: 5, y: 0, genome });
    world.step();
    expect(alive(world, id).pointer).toBe(22);
  });

  it('пустых нет, стена не считается пустой: код 1', () => {
    const world = emptyWorld();
    const id = world.placeBot({ x: 0, y: 0, genome });
    for (const [x, y] of [
      [15, 0],
      [1, 0],
      [15, 1],
      [0, 1],
      [1, 1],
    ])
      world.placeRemains(x, y, 100);
    world.step();
    expect(alive(world, id).pointer).toBe(21);
  });
});

describe('код цели', () => {
  const commands = ['move', 'eat', 'look', 'share', 'give'] as const;

  for (const name of commands) {
    it(`${name}: пусто, стена, останки, чужой, родня`, () => {
      const pointerWith = (
        setup: Partial<BotSetup>,
        prepare?: (world: World, id: number) => void,
      ) => {
        const world = emptyWorld();
        const id = world.placeBot(actor(COMMANDS[name], setup));
        prepare?.(world, id);
        world.step();
        return alive(world, id).pointer;
      };
      expect(pointerWith({})).toBe(jumpedBy(2));
      expect(pointerWith({ y: 0, direction: 6 })).toBe(jumpedBy(3));
      expect(pointerWith({ y: 15, direction: 2 })).toBe(jumpedBy(3));
      expect(pointerWith({}, (world) => world.placeRemains(6, 5, 50))).toBe(jumpedBy(4));
      expect(pointerWith({}, (world) => world.placeBot(neighbor()))).toBe(jumpedBy(5));
      expect(pointerWith({}, (world, id) => world.placeBot(neighbor({ relativeOf: id })))).toBe(
        jumpedBy(6),
      );
    });
  }
});

describe('move', () => {
  it('идёт во все восемь сторон, сам не поворачивается', () => {
    const targets = [
      [5, 4],
      [6, 4],
      [6, 5],
      [6, 6],
      [5, 6],
      [4, 6],
      [4, 5],
      [4, 4],
    ];
    for (const [parameter, [x, y]] of targets.entries()) {
      const world = emptyWorld();
      const id = world.placeBot({
        x: 5,
        y: 5,
        direction: 3,
        genome: [COMMANDS.move, parameter + 5],
      });
      world.step();
      expect(alive(world, id)).toMatchObject({ x, y, direction: 3 });
      expect(cellOf(world, 5, 5)).toBe(CELL.empty);
    }
  });

  it('проходит через левый и правый край, в том числе наискосок', () => {
    for (const [x, parameter, toX, toY] of [
      [15, 2, 0, 5],
      [0, 6, 15, 5],
      [15, 1, 0, 4],
      [0, 5, 15, 6],
    ]) {
      const world = emptyWorld();
      const id = world.placeBot({ x, y: 5, genome: [COMMANDS.move, parameter] });
      world.step();
      expect(alive(world, id)).toMatchObject({ x: toX, y: toY });
    }
  });

  it('не идёт сквозь стену и в занятую клетку', () => {
    const world = emptyWorld();
    const top = world.placeBot({ x: 5, y: 0, genome: [COMMANDS.move, 0] });
    const bottom = world.placeBot({ x: 5, y: 15, genome: [COMMANDS.move, 4] });
    const blocked = world.placeBot({ x: 8, y: 8, genome: [COMMANDS.move, RIGHT] });
    world.placeRemains(9, 8, 50);
    world.step();
    expect(alive(world, top)).toMatchObject({ x: 5, y: 0 });
    expect(alive(world, bottom)).toMatchObject({ x: 5, y: 15 });
    expect(alive(world, blocked)).toMatchObject({ x: 8, y: 8 });
  });

  it('с суши в воду и из воды на сушу ходит свободно', () => {
    const world = emptyWorld({ elevation: (x) => (x === 6 ? 0 : BARREN) });
    const toWater = world.placeBot({ x: 5, y: 5, genome: [COMMANDS.move, RIGHT] });
    const toLand = world.placeBot({ x: 6, y: 9, genome: [COMMANDS.move, RIGHT] });
    world.step();
    expect(alive(world, toWater).x).toBe(6);
    expect(alive(world, toLand).x).toBe(7);
  });
});

describe('share и give', () => {
  it('look ничего не меняет', () => {
    const world = emptyWorld({ turnCost: 0 });
    const id = world.placeBot(actor(COMMANDS.look));
    const other = world.placeBot(neighbor({ energy: 100 }));
    world.step();
    expect(alive(world, id)).toMatchObject({ x: 5, energy: 500 });
    expect(alive(world, other)).toMatchObject({ x: 6, energy: 100 });
  });

  it('share отдаёт половину разницы энергии и минералов, если своих больше', () => {
    const world = emptyWorld({ turnCost: 0 });
    const id = world.placeBot(actor(COMMANDS.share, { energy: 405, minerals: 50 }));
    const other = world.placeBot(neighbor({ energy: 100, minerals: 21 }));
    world.step();
    expect(alive(world, id)).toMatchObject({ energy: 253, minerals: 36 });
    expect(alive(world, other)).toMatchObject({ energy: 252, minerals: 35, diet: [0, 0, 0, 0] });
  });

  it('share решает про энергию и минералы отдельно', () => {
    const world = emptyWorld({ turnCost: 0 });
    const id = world.placeBot(actor(COMMANDS.share, { energy: 100, minerals: 50 }));
    const other = world.placeBot(neighbor({ energy: 400, minerals: 10 }));
    world.step();
    expect(alive(world, id)).toMatchObject({ energy: 100, minerals: 30 });
    expect(alive(world, other)).toMatchObject({ energy: 400, minerals: 30 });
  });

  it('give отдаёт giveShare процентов даже более богатому', () => {
    const world = emptyWorld({ turnCost: 0 });
    const id = world.placeBot(actor(COMMANDS.give, { energy: 103, minerals: 50 }));
    const other = world.placeBot(neighbor({ energy: 400, minerals: 60 }));
    world.step();
    expect(alive(world, id)).toMatchObject({ energy: 78, minerals: 38 });
    expect(alive(world, other)).toMatchObject({ energy: 425, minerals: 72, diet: [0, 0, 0, 0] });
  });

  it('минералы сверх maxMinerals остаются у дающего', () => {
    const world = emptyWorld({ turnCost: 0 });
    const id = world.placeBot(actor(COMMANDS.give, { minerals: 400 }));
    const other = world.placeBot(neighbor({ minerals: 990 }));
    world.step();
    expect(alive(world, id).minerals).toBe(391);
    expect(alive(world, other).minerals).toBe(999);
  });
});

describe('eat', () => {
  it('стоит eatCost даже мимо', () => {
    const world = emptyWorld({ turnCost: 0 });
    const id = world.placeBot(actor(COMMANDS.eat));
    world.step();
    expect(alive(world, id)).toMatchObject({ energy: 496, x: 5, diet: [0, 0, 0, 0] });
  });

  it('съедает всю энергию останков, клетка пустеет', () => {
    const world = emptyWorld({ turnCost: 0 });
    const id = world.placeBot(actor(COMMANDS.eat));
    world.placeRemains(6, 5, 70);
    world.step();
    expect(alive(world, id)).toMatchObject({ energy: 566, x: 5, diet: [0, 0, 255, 0] });
    expect(cellOf(world, 6, 5)).toBe(CELL.empty);
    expect(world.stats().remains).toBe(0);
  });

  function attack(hunter: Partial<BotSetup>, prey: Partial<BotSetup>) {
    const world = emptyWorld({ turnCost: 0 });
    const hunterId = world.placeBot(actor(COMMANDS.eat, hunter));
    const preyId = world.placeBot(neighbor(prey));
    world.step();
    return { world, hunter: world.inspect(hunterId), prey: world.inspect(preyId) };
  }

  it('исход 1: минералов у хищника не меньше, жертва съедена без останков', () => {
    const { world, hunter, prey } = attack({ minerals: 50 }, { energy: 201, minerals: 30 });
    expect(prey).toBeNull();
    // 500 - 4 + 100 + 201 / 2
    expect(hunter).toMatchObject({ energy: 696, minerals: 20, x: 5, diet: [0, 0, 0, 255] });
    expect(cellOf(world, 6, 5)).toBe(CELL.empty);
  });

  it('исход 1 при равенстве минералов', () => {
    const { hunter, prey } = attack({ minerals: 30 }, { minerals: 30 });
    expect(prey).toBeNull();
    expect(hunter).toMatchObject({ energy: 846, minerals: 0 });
  });

  it('исход 2: броня пробита энергией', () => {
    const { hunter, prey } = attack({ minerals: 10 }, { energy: 100, minerals: 60 });
    expect(prey).toBeNull();
    // 500 - 4 - 2 * 50 + 150
    expect(hunter).toMatchObject({ energy: 546, minerals: 0, diet: [0, 0, 0, 255] });
  });

  it('исход 2: энергии ровно на броню хватает', () => {
    const { hunter, prey } = attack({ energy: 104 }, { energy: 100, minerals: 50 });
    expect(prey).toBeNull();
    expect(hunter).toMatchObject({ energy: 150, minerals: 0 });
  });

  it('исход 3: хищник погиб, у жертвы осталась часть брони', () => {
    const { world, hunter, prey } = attack({ energy: 104, minerals: 10 }, { minerals: 61 });
    expect(hunter).toBeNull();
    expect(prey).toMatchObject({ energy: 500, minerals: 1 });
    expect(cellOf(world, 5, 5)).toBe(CELL.remains);
  });

  it('исход 3: затраты на броню округляются вниз', () => {
    const { prey } = attack({ energy: 9 }, { minerals: 50 });
    expect(prey?.minerals).toBe(50 - 2);
  });

  it('в добычу идёт добыча минус затраты на броню, но не меньше 0', () => {
    const { hunter } = attack({}, { energy: 10, minerals: 200 });
    // Добыча 105, затраты 400
    expect(hunter).toMatchObject({ energy: 201, diet: [0, 0, 0, 0] });
  });

  it('родню тоже атакует', () => {
    const world = emptyWorld();
    const id = world.placeBot(actor(COMMANDS.eat));
    const relative = world.placeBot(neighbor({ relativeOf: id }));
    world.step();
    expect(world.inspect(relative)).toBeNull();
    expect(world.stats()).toMatchObject({ population: 1, families: 1 });
  });
});

describe('attackGenome', () => {
  const difference = (world: World, id: number) =>
    alive(world, id).genome.filter((gene, i) => gene !== (i === 0 ? COMMANDS.look : 34)).length;

  it('меняет ген соседа прямо перед собой, указатель +1', () => {
    const world = emptyWorld({ turnCost: 0 });
    const genome = Array(64).fill(COMMANDS.attackGenome);
    const id = world.placeBot({ x: 5, y: 5, direction: RIGHT, genome });
    const other = world.placeBot(neighbor());
    world.step();
    expect(alive(world, id)).toMatchObject({ energy: 490, pointer: 1 });
    expect(difference(world, other)).toBeLessThanOrEqual(1);
    run(world, 9);
    expect(difference(world, other)).toBeGreaterThan(5);
  });

  it('параметр не учитывает, без бота впереди бесплатна', () => {
    const world = emptyWorld({ turnCost: 0 });
    const id = world.placeBot(actor(COMMANDS.attackGenome));
    const other = world.placeBot(neighbor());
    world.placeRemains(5, 4, 100);
    world.step();
    expect(alive(world, id)).toMatchObject({ energy: 500, pointer: 1 });
    expect(difference(world, other)).toBe(0);
  });

  it('не хватило энергии: нападающий погиб, геном соседа цел', () => {
    for (let x = 0; x < 16; x += 2) {
      const world = emptyWorld({ turnCost: 0 });
      const genome = [COMMANDS.attackGenome];
      const id = world.placeBot({ x, y: 5, direction: RIGHT, energy: 10, genome });
      const other = world.placeBot(neighbor({ x: x + 1 }));
      world.step();
      expect(world.inspect(id)).toBeNull();
      expect(difference(world, other)).toBe(0);
    }
  });
});

describe('деление', () => {
  const divider = (setup: Partial<BotSetup> = {}): BotSetup => ({
    x: 5,
    y: 5,
    genome: [COMMANDS.divide],
    ...setup,
  });

  it('энергия и минералы пополам, нечётная единица родителю, потомок с чистой историей', () => {
    const world = emptyWorld({ turnCost: 0 });
    world.placeBot(divider({ energy: 401, minerals: 7, direction: 3 }));
    world.step();
    const [parent, child] = allBots(world);
    expect(parent).toMatchObject({ energy: 126, minerals: 4, age: 1 });
    expect(child).toMatchObject({
      id: parent.id + 1,
      energy: 125,
      minerals: 3,
      age: 0,
      pointer: 0,
      health: HEALTH.healthy,
      diet: [0, 0, 0, 0],
      family: parent.family,
      x: 6,
      y: 6,
    });
    expect(child.genome).toEqual(parent.genome);
  });

  it('место ищет по часовой стрелке от своего направления', () => {
    const world = emptyWorld();
    world.placeBot(divider({ direction: 7 }));
    world.placeRemains(4, 4, 100);
    world.placeRemains(5, 4, 100);
    world.step();
    expect(allBots(world)[1]).toMatchObject({ x: 6, y: 4 });
  });

  it('направление потомка случайное', () => {
    const world = emptyWorld({ turnCost: 0, rules: { divideCost: 0 } });
    for (let x = 0; x < 16; x += 2) world.placeBot(divider({ x }));
    world.step();
    const children = allBots(world).slice(8);
    expect(new Set(children.map((bot) => bot.direction)).size).toBeGreaterThan(3);
  });

  it('нет места: родитель умирает, остаются останки', () => {
    const world = emptyWorld();
    const id = world.placeBot(divider({ y: 0 }));
    for (const [x, y] of [
      [4, 0],
      [6, 0],
      [4, 1],
      [5, 1],
      [6, 1],
    ])
      world.placeRemains(x, y, 100);
    world.step();
    expect(world.inspect(id)).toBeNull();
    expect(world.stats()).toMatchObject({ population: 0, remains: 6 });
  });

  it('не хватило энергии на деление: умирает без потомка', () => {
    const world = emptyWorld({ turnCost: 0 });
    world.placeBot(divider({ energy: 150 }));
    world.step();
    expect(world.stats()).toMatchObject({ population: 0, remains: 1 });
  });

  it('потомок без единицы энергии сразу становится останками', () => {
    const world = emptyWorld({ turnCost: 0 });
    const id = world.placeBot(divider({ energy: 151 }));
    world.step();
    expect(alive(world, id).energy).toBe(1);
    expect(world.stats()).toMatchObject({ population: 1, remains: 1, families: 1 });
  });

  it('мутация потомка зависит от ползунка и меняет один ген', () => {
    const mutants = (mutationChance: number) => {
      const world = emptyWorld({ live: { mutationChance } });
      for (let y = 0; y < 16; y += 3) {
        for (let x = 0; x < 16; x += 2) world.placeBot(divider({ x, y }));
      }
      const parent = allBots(world)[0].genome;
      world.step();
      const changes = allBots(world)
        .slice(48)
        .map((bot) => bot.genome.filter((gene, i) => gene !== parent[i]).length);
      expect(changes).toHaveLength(48);
      expect(Math.max(...changes)).toBeLessThanOrEqual(1);
      return changes.filter((count) => count > 0).length;
    };
    expect(mutants(0)).toBe(0);
    expect(mutants(100)).toBeGreaterThan(40);
    expect(mutants(50)).toBeGreaterThan(10);
    expect(mutants(50)).toBeLessThan(38);
  });
});

describe('семья', () => {
  /** Родитель, у которого `changed` генов не как у основателя семьи. */
  function childOf(changed: number, familyColorShift = 30) {
    const world = emptyWorld({ rules: { familyDistance: 3, familyColorShift } });
    const founder = world.placeBot({ x: 1, y: 1, genome: [COMMANDS.divide] });
    const genome = [COMMANDS.divide, ...Array(changed).fill(0)];
    const parent = world.placeBot({ x: 8, y: 8, genome, relativeOf: founder });
    world.step();
    const child = allBots(world)[3];
    return { world, founder: alive(world, founder), parent: alive(world, parent), child };
  }

  it('отличий не больше familyDistance: семья прежняя', () => {
    const { world, founder, child } = childOf(3);
    expect(child.family).toBe(founder.family);
    expect(world.stats().families).toBe(1);
  });

  it('отличий больше: потомок основал новую, номер следующий, родитель в прежней', () => {
    const { world, founder, parent, child } = childOf(4);
    expect(child.family).toBe(founder.family + 1);
    expect(parent.family).toBe(founder.family);
    expect(world.stats().families).toBe(2);
  });

  it('цвет новой семьи сдвинут не дальше familyColorShift и ограничен 0–255', () => {
    const colorOf = (world: World, x: number, y: number) => {
      const start = (y * 16 + x) * 4;
      return [...snapshotOf(world).familyColor.subarray(start, start + 4)];
    };
    const near = childOf(4);
    const [r, g, b, a] = colorOf(near.world, near.child.x, near.child.y);
    for (const channel of [r, g, b]) {
      expect(channel).toBeGreaterThanOrEqual(98);
      expect(channel).toBeLessThanOrEqual(158);
    }
    expect([r, g, b]).not.toEqual([128, 128, 128]);
    expect(a).toBe(255);
    expect(colorOf(near.world, 8, 8)).toEqual([128, 128, 128, 255]);

    const far = childOf(4, 1_000_000);
    for (const channel of colorOf(far.world, far.child.x, far.child.y).slice(0, 3)) {
      expect([0, 255]).toContain(channel);
    }
  });

  it('дети основателя новой семьи сравниваются уже с ним', () => {
    const { world, child } = childOf(4);
    world.step();
    const grandchild = allBots(world).find((bot) => bot.age === 0 && bot.family === child.family);
    expect(grandchild).toBeDefined();
  });

  it('места исчезнувших семей достаются новым: семей за историю больше, чем клеток', () => {
    const world = emptyWorld({ rules: { remainsEnergy: 0 } });
    const first = alive(world, world.placeBot({ x: 0, y: 0, energy: 1 })).family;
    for (let i = 1; i <= 600; i++) {
      world.step();
      expect(world.stats()).toMatchObject({ population: 0, families: 0, remains: 0 });
      const id = world.placeBot({ x: 0, y: 0, energy: 1 });
      expect(alive(world, id).family).toBe(first + i);
    }
  });

  it('исчезает с последним членом, номер не используется снова', () => {
    const world = emptyWorld();
    const doomed = world.placeBot({ x: 5, y: 5, energy: 1 });
    const { family } = alive(world, doomed);
    world.step();
    expect(world.stats().families).toBe(0);
    const next = world.placeBot({ x: 1, y: 1 });
    expect(alive(world, next).family).toBe(family + 1);
    expect(next).toBe(doomed + 1);
  });
});
