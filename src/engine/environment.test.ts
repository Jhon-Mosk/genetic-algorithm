import { describe, expect, it } from 'vitest';
import { sunAt } from '#/src/engine/environment.ts';
import { createEngine, DEFAULT_CONFIG } from '#/src/engine/index.ts';
import { createElevation } from '#/src/engine/terrain.ts';
import {
  alive,
  emptyWorld,
  snapshotOf,
  type TestWorldOptions,
} from '#/src/engine/world.fixture.ts';

describe('рельеф', () => {
  it('на 10 картах со стартовыми настройками есть суша, море, мелководье и свет', () => {
    const { live, rules } = DEFAULT_CONFIG;
    for (let seed = 1; seed <= 10; seed++) {
      const { elevation } = createEngine({ ...DEFAULT_CONFIG, seed }).terrain;
      const share = (test: (elevation: number) => boolean) =>
        elevation.filter(test).length / elevation.length;
      const land = share((h) => h >= live.seaLevel);
      expect(land, `суша, карта ${seed}`).toBeGreaterThanOrEqual(0.25);
      expect(land, `суша, карта ${seed}`).toBeLessThanOrEqual(0.75);
      const shallow = share((h) => h < live.seaLevel && h >= live.seaLevel - rules.mineralRange);
      expect(shallow, `мелководье, карта ${seed}`).toBeGreaterThan(0.05);
      const lit = share((h) => h >= live.seaLevel && h < live.seaLevel + rules.lightRange);
      expect(lit, `свет, карта ${seed}`).toBeGreaterThan(0.05);
    }
  });

  it('занимает весь диапазон высот и зависит от seed', () => {
    const first = createElevation(1, 200, 120);
    expect(first.reduce((a, b) => Math.min(a, b))).toBe(0);
    expect(first.reduce((a, b) => Math.max(a, b))).toBe(255);
    expect(createElevation(1, 200, 120)).toEqual(first);
    expect(createElevation(2, 200, 120)).not.toEqual(first);
  });

  it('плавный, в том числе на стыке левого и правого края', () => {
    const [width, height] = [400, 240];
    const elevation = createElevation(3, width, height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const here = elevation[y * width + x];
        expect(Math.abs(here - elevation[y * width + ((x + 1) % width)])).toBeLessThan(30);
      }
    }
  });

  it('правка полученного рельефа не влияет на мир', () => {
    const world = emptyWorld({ elevation: 128 });
    world.terrain.elevation.fill(0);
    const id = world.placeBot({ x: 8, y: 5 });
    world.step();
    expect(alive(world, id).energy).toBe(500 + 12 - 3);
  });
});

describe('день и ночь', () => {
  it('на ходу 0 полдень посередине карты, полночь у края, перепад плавный', () => {
    const sun = Array.from({ length: 400 }, (_, x) => sunAt(x, 400, 0, 400));
    expect(sun[200]).toBe(255);
    expect(sun[0]).toBe(0);
    expect(sun[100]).toBe(128);
    expect(sun[300]).toBe(128);
    for (let x = 0; x < 400; x++) {
      expect(Math.abs(sun[x] - sun[(x + 1) % 400])).toBeLessThan(4);
    }
  });

  it('полдень на ходу 0 ровно в столбце floor(width / 2) при любой ширине', () => {
    for (const width of [16, 17, 101, 400, 1023]) {
      const sun = Array.from({ length: width }, (_, x) => sunAt(x, width, 0, 400));
      const noon = Math.floor(width / 2);
      expect(sun[noon], `ширина ${width}`).toBe(255);
      expect(sun[noon - 1], `ширина ${width}`).toBe(sun[noon + 1]);
    }
  });

  it('ночь идёт слева направо и обходит карту за dayLength ходов', () => {
    for (let x = 0; x < 400; x += 7) {
      expect(sunAt((x + 50) % 400, 400, 50, 400)).toBe(sunAt(x, 400, 0, 400));
      expect(sunAt(x, 400, 400, 400)).toBe(sunAt(x, 400, 0, 400));
    }
    expect(sunAt(300, 400, 25, 100)).toBe(255);
  });

  it('снимок показывает солнце по столбцам на текущий ход', () => {
    const world = emptyWorld();
    for (let i = 0; i < 100; i++) world.step();
    const expected = Array.from({ length: 16 }, (_, x) => sunAt(x, 16, 100, 400));
    expect([...snapshotOf(world).daylight]).toEqual(expected);
  });
});

/** Сколько энергии даст один фотосинтез на ходу 0. */
function lightIncome(options: TestWorldOptions, x = 8): number {
  const world = emptyWorld({ ...options, turnCost: 0 });
  const id = world.placeBot({ x, y: 5 });
  world.step();
  return alive(world, id).energy - 500;
}

describe('свет', () => {
  it('у берега полный, с высотой слабеет, за пределом и под водой нулевой', () => {
    expect(lightIncome({ elevation: 128 })).toBe(12);
    expect(lightIncome({ elevation: 158 })).toBe(6);
    expect(lightIncome({ elevation: 182 })).toBe(1);
    expect(lightIncome({ elevation: 187 })).toBe(0);
    expect(lightIncome({ elevation: 188 })).toBe(0);
    expect(lightIncome({ elevation: 127 })).toBe(0);
  });

  it('последняя освещённая высота: lightRange - 1', () => {
    expect(lightIncome({ elevation: 187, rules: { lightMax: 60 } })).toBe(1);
    expect(lightIncome({ elevation: 188, rules: { lightMax: 60 } })).toBe(0);
  });

  it('ночью остаётся nightLight процентов', () => {
    expect(lightIncome({ elevation: 128 }, 0)).toBe(3);
    expect(lightIncome({ elevation: 128, rules: { nightLight: 0 } }, 0)).toBe(0);
    // Солнце 128 из 255: доля 30 + 70 * 128 / 255 = 65,1%
    expect(lightIncome({ elevation: 128 }, 4)).toBe(7);
  });

  it('округляется один раз, после всех умножений', () => {
    // 11,8 * 300% = 35,4. С округлением посередине вышло бы 33
    expect(lightIncome({ elevation: 129, live: { light: 300 } })).toBe(35);
    expect(lightIncome({ elevation: 128, live: { light: 0 } })).toBe(0);
  });
});

/** Сколько минералов бот накопит за ход. */
function mineralIncome(options: TestWorldOptions, minerals = 0): number {
  const world = emptyWorld(options);
  const id = world.placeBot({ x: 5, y: 5, minerals });
  world.step();
  return alive(world, id).minerals - minerals;
}

describe('минералы', () => {
  it('копятся на глубине от 1 до mineralRange, округление вверх', () => {
    expect(mineralIncome({ elevation: 128 })).toBe(0);
    expect(mineralIncome({ elevation: 127 })).toBe(3);
    // Глубина 11: 3 * 20 / 30 = 2 ровно, глубина 10: 2,1
    expect(mineralIncome({ elevation: 117 })).toBe(2);
    expect(mineralIncome({ elevation: 118 })).toBe(3);
    expect(mineralIncome({ elevation: 98 })).toBe(1);
    expect(mineralIncome({ elevation: 97 })).toBe(0);
  });

  it('ползунок умножает до округления', () => {
    // 2,9 * 200% = 5,8
    expect(mineralIncome({ elevation: 126, live: { minerals: 200 } })).toBe(6);
    expect(mineralIncome({ elevation: 126, live: { minerals: 0 } })).toBe(0);
  });

  it('не больше maxMinerals', () => {
    expect(mineralIncome({ elevation: 127 }, 998)).toBe(1);
    expect(mineralIncome({ elevation: 127 }, 999)).toBe(0);
  });

  it('движение моря сразу меняет свет и минералы, но никого не убивает', () => {
    const world = emptyWorld({ elevation: 128 });
    const id = world.placeBot({ x: 8, y: 5 });
    world.apply({ type: 'settings', changes: { seaLevel: 129 } });
    expect(snapshotOf(world).seaLevel).toBe(129);
    world.step();
    expect(alive(world, id)).toMatchObject({ energy: 497, minerals: 3 });
  });
});
