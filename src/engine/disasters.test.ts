import { describe, expect, it } from 'vitest';
import { CELL, COMMANDS, HEALTH } from '#/src/engine/index.ts';
import { alive, emptyWorld, run, snapshotOf } from '#/src/engine/world.fixture.ts';
import type { World } from '#/src/engine/world.ts';

const cellOf = (world: World, x: number, y: number) =>
  snapshotOf(world).cell[y * world.config.width + x];
/** Боты стоят на месте. */
const IDLE = Array(64).fill(COMMANDS.look);

describe('метеорит', () => {
  it('в середине пусто, на краю останки, дальше ничего', () => {
    const world = emptyWorld();
    for (let x = 2; x <= 14; x++) world.placeBot({ x, y: 8 });
    // Радиус 4, край с расстояния 3
    expect(world.apply({ type: 'meteorite', x: 8, y: 8, radius: 4 })).toBe(true);
    const row = Array.from({ length: 13 }, (_, i) => cellOf(world, i + 2, 8));
    const { empty, bot, remains } = CELL;
    expect(row).toEqual([
      bot,
      bot,
      remains,
      remains,
      empty,
      empty,
      empty,
      empty,
      empty,
      remains,
      remains,
      bot,
      bot,
    ]);
    expect(world.stats()).toMatchObject({ population: 4, remains: 4, families: 4 });
  });

  it('старые останки в середине исчезают, на краю лежат нетронутыми', () => {
    const world = emptyWorld();
    world.placeRemains(8, 7, 40);
    world.placeRemains(8, 4, 40);
    world.apply({ type: 'meteorite', x: 8, y: 8, radius: 4 });
    expect(cellOf(world, 8, 7)).toBe(CELL.empty);
    expect(snapshotOf(world).energy[4 * 16 + 8]).toBe(40);
    expect(world.stats().remains).toBe(1);
  });

  it('сравнивает расстояние по кругу, а не по квадрату', () => {
    const world = emptyWorld();
    const corner = world.placeBot({ x: 11, y: 11 });
    world.apply({ type: 'meteorite', x: 8, y: 8, radius: 4 });
    expect(world.inspect(corner)).not.toBeNull();
  });

  it('достаёт через боковой край, но не через верхний', () => {
    const world = emptyWorld();
    const side = world.placeBot({ x: 15, y: 0 });
    const bottom = world.placeBot({ x: 0, y: 15 });
    world.apply({ type: 'meteorite', x: 0, y: 0, radius: 4 });
    expect(world.inspect(side)).toBeNull();
    expect(world.inspect(bottom)).not.toBeNull();
  });
});

describe('эпидемия', () => {
  const sickIds = (world: World) => {
    const { botId, health } = snapshotOf(world);
    return [...botId].filter((_, cell) => health[cell] === HEALTH.sick);
  };

  it('начинается в самой многочисленной семье, при равенстве с меньшим номером', () => {
    const world = emptyWorld();
    world.placeBot({ x: 0, y: 0 });
    const a = world.placeBot({ x: 3, y: 0 });
    const a2 = world.placeBot({ x: 6, y: 0, relativeOf: a });
    const b = world.placeBot({ x: 0, y: 4 });
    const b2 = world.placeBot({ x: 3, y: 4, relativeOf: b });
    expect(world.apply({ type: 'epidemic' })).toBe(true);
    expect([a, a2]).toContain(sickIds(world)[0]);
    expect(world.stats().sick).toBe(1);

    const b3 = world.placeBot({ x: 6, y: 4, relativeOf: b });
    world.apply({ type: 'epidemic' });
    expect([b, b2, b3].filter((id) => sickIds(world).includes(id))).toHaveLength(1);
  });

  it('пропускает больных и переболевших, потом берёт следующую семью', () => {
    const world = emptyWorld({ rules: { sickTurns: 1 } });
    const a = world.placeBot({ x: 0, y: 0 });
    const a2 = world.placeBot({ x: 5, y: 0, relativeOf: a });
    const b = world.placeBot({ x: 0, y: 5 });
    world.apply({ type: 'epidemic' });
    world.step();
    world.apply({ type: 'epidemic' });
    world.apply({ type: 'epidemic' });
    const health = [a, a2].map((id) => alive(world, id).health).sort();
    expect(health).toEqual([HEALTH.sick, HEALTH.immune]);
    expect(alive(world, b).health).toBe(HEALTH.sick);
    expect(world.apply({ type: 'epidemic' })).toBe(false);
    expect(world.journal).toHaveLength(3);
  });

  it('сразу заболевают epidemicStart ботов: сначала самая большая семья, потом следующая', () => {
    const world = emptyWorld({ rules: { epidemicStart: 4 } });
    const small = world.placeBot({ x: 0, y: 0 });
    const a = world.placeBot({ x: 0, y: 4 });
    const large = [a, ...[3, 6].map((x) => world.placeBot({ x, y: 4, relativeOf: a }))];
    const b = world.placeBot({ x: 0, y: 8 });
    const middle = [b, world.placeBot({ x: 3, y: 8, relativeOf: b })];
    expect(world.apply({ type: 'epidemic' })).toBe(true);
    const sick = sickIds(world);
    expect(sick).toHaveLength(4);
    expect(sick).toEqual(expect.arrayContaining(large));
    expect(middle.filter((id) => sick.includes(id))).toHaveLength(1);
    expect(world.journal).toHaveLength(1);

    // Здоровых меньше, чем epidemicStart: заболевают все, кто остался
    expect(world.apply({ type: 'epidemic' })).toBe(true);
    expect(sickIds(world)).toEqual(expect.arrayContaining([small, ...middle, ...large]));
    expect(world.apply({ type: 'epidemic' })).toBe(false);
  });

  it('больной платит sickCost, выздоравливает через sickTurns и больше не болеет', () => {
    const world = emptyWorld({ rules: { sickTurns: 3 } });
    const id = world.placeBot({ x: 5, y: 5 });
    world.apply({ type: 'epidemic' });
    run(world, 2);
    expect(alive(world, id)).toMatchObject({ health: HEALTH.sick, energy: 500 - 2 * 9 });
    world.step();
    expect(alive(world, id)).toMatchObject({ health: HEALTH.immune, energy: 500 - 3 * 9 });
    expect(world.stats().sick).toBe(0);
    world.step();
    expect(alive(world, id).energy).toBe(500 - 3 * 9 - 3);
    expect(world.apply({ type: 'epidemic' })).toBe(false);
  });

  it('за ход переходит только на соседей больного, дальше со следующего хода', () => {
    const world = emptyWorld({ rules: { infectionChance: 100 } });
    const first = world.placeBot({ x: 5, y: 5, genome: IDLE });
    world.apply({ type: 'epidemic' });
    const chain = [6, 7, 8].map((x) =>
      world.placeBot({ x, y: 5, genome: IDLE, relativeOf: first }),
    );
    const health = () => chain.map((id) => alive(world, id).health);
    world.step();
    expect(health()).toEqual([1, 0, 0]);
    world.step();
    expect(health()).toEqual([1, 1, 0]);
    world.step();
    expect(health()).toEqual([1, 1, 1]);
    expect(world.stats().sick).toBe(4);
  });

  it('заражает по похожести геномов, семья не важна', () => {
    const world = emptyWorld({ rules: { infectionChance: 100, infectionDistance: 8 } });
    const genome = (changed: number) => IDLE.with(0, IDLE[0]).fill(0, 1, 1 + changed);
    world.placeBot({ x: 5, y: 5, genome: IDLE });
    world.apply({ type: 'epidemic' });
    const near = world.placeBot({ x: 6, y: 5, genome: genome(8) });
    const far = world.placeBot({ x: 4, y: 5, genome: genome(9) });
    world.step();
    expect(alive(world, near).health).toBe(HEALTH.sick);
    expect(alive(world, far).health).toBe(HEALTH.healthy);
  });

  it('шанс заражения: 0% никого, 50% часть соседей', () => {
    const infected = (infectionChance: number) => {
      const world = emptyWorld({ rules: { infectionChance }, size: { width: 48, height: 16 } });
      let count = 0;
      for (let x = 1; x < 48; x += 4) {
        world.placeBot({ x, y: 5, genome: IDLE });
        world.apply({ type: 'epidemic' });
      }
      for (let x = 2; x < 48; x += 4) world.placeBot({ x, y: 5, genome: IDLE });
      world.step();
      count = world.stats().sick - 12;
      return count;
    };
    expect(infected(0)).toBe(0);
    expect(infected(100)).toBe(12);
    expect(infected(50)).toBeGreaterThan(1);
    expect(infected(50)).toBeLessThan(11);
  });

  it('потомку не передаются ни болезнь, ни иммунитет', () => {
    for (const sickTurns of [0, 5]) {
      const world = emptyWorld({ rules: { sickTurns, infectionChance: 0 } });
      const id = world.placeBot({ x: 5, y: 5, genome: [COMMANDS.divide] });
      world.apply({ type: 'epidemic' });
      world.step();
      expect(alive(world, id).health).toBe(sickTurns ? HEALTH.sick : HEALTH.immune);
      expect(alive(world, id + 1).health).toBe(HEALTH.healthy);
    }
  });
});
