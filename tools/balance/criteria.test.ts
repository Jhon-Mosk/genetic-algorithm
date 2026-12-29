import { describe, expect, it } from 'vitest';
import { judge, type MapSummary, summarize } from '#/tools/balance/criteria.ts';
import type { Sample, WorldResult } from '#/tools/balance/simulate.ts';

const sample = (tick: number, population: number, byDiet: Sample['byDiet']): Sample => ({
  tick,
  population,
  byDiet,
  remains: 0,
  families: 2,
  sick: 0,
});

const result = (samples: Sample[], extra: Partial<WorldResult> = {}): WorldResult => ({
  map: 1,
  ticks: 1000,
  samples,
  epidemics: [],
  meteorites: [],
  ticksPerSecond: 500,
  ...extra,
});

/** Мир с одинаковой второй половиной. */
const steady = (population: number, byDiet: Sample['byDiet']) =>
  summarize(
    result([
      sample(0, 1, [0, 0, 0, 0]),
      sample(500, population, byDiet),
      sample(1000, population, byDiet),
    ]),
  );

describe('сводка по карте', () => {
  it('первую половину прогона не считает в средних', () => {
    const summary = summarize(
      result([
        sample(0, 1, [1, 0, 0, 0]),
        sample(500, 2000, [1000, 0, 0, 1000]),
        sample(1000, 4000, [4000, 0, 0, 0]),
      ]),
    );
    expect(summary.meanPopulation).toBe(3000);
    expect(summary.minPopulation).toBe(2000);
    expect(summary.meanPredators).toBe(500);
    expect(summary.dietShare).toEqual([0.75, 0, 0, 0.25]);
    expect(summary.thousandAt).toBe(500);
  });

  it('для хищников нужны и доля 3%, и 30 штук', () => {
    expect(steady(1000, [970, 0, 0, 30]).predators).toBe(true);
    expect(steady(1001, [971, 0, 0, 30]).predators).toBe(false);
    expect(steady(100, [71, 0, 0, 29]).predators).toBe(false);
  });

  it('разнообразие: ровно 85% ещё проходит', () => {
    expect(steady(100, [85, 15, 0, 0]).diverse).toBe(true);
    expect(steady(100, [86, 14, 0, 0]).diverse).toBe(false);
  });

  it('вымерший мир не жив и не разнообразен', () => {
    const summary = steady(0, [0, 0, 0, 0]);
    expect(summary.alive).toBe(false);
    expect(summary.diverse).toBe(false);
    expect(summary.thousandAt).toBeNull();
  });

  it('считает долю переболевших от начала эпидемии', () => {
    const summary = summarize(
      result([sample(1000, 10, [0, 0, 0, 0])], {
        epidemics: [{ tick: 500, population: 200, infected: 10 }],
      }),
    );
    expect(summary.infectedShare).toBe(0.05);
  });
});

describe('итог по критериям', () => {
  const rich = steady(5000, [2000, 2000, 0, 1000]);
  const poor = steady(5000, [5000, 0, 0, 0]);
  const tenMaps = (good: number): MapSummary[] =>
    Array.from({ length: 10 }, (_, i) => (i < good ? rich : poor));
  const passed = (maps: MapSummary[], ticks = 50_000, intervened = false) =>
    Object.fromEntries(judge(maps, ticks, intervened).map((v) => [v.criterion, v.passed]));

  it('пороги по числу карт', () => {
    expect(passed(tenMaps(5))).toMatchObject({ 1: true, 2: true, 4: true, 5: false });
    expect(passed(tenMaps(4))[2]).toBe(false);
    expect(passed(tenMaps(7))[5]).toBe(true);
  });

  it('на коротком прогоне и не на 10 картах не выносит приговор', () => {
    expect(passed(tenMaps(5), 5000)[1]).toBeNull();
    expect(passed([rich])[2]).toBeNull();
    expect(passed(tenMaps(5), 50_000, true)[2]).toBeNull();
  });

  it('критерии 6 и 7 есть только в прогонах со своим вмешательством', () => {
    expect(passed(tenMaps(5))).not.toHaveProperty('6');
    const sick = tenMaps(5).map((map, i) => ({ ...map, infectedShare: i < 6 ? 0.05 : 0.04 }));
    expect(passed(sick, 30_000, true)[6]).toBe(true);
    const struck = tenMaps(5).map((map) => ({ ...map, meteorite: true }));
    expect(passed(struck, 30_000, true)[7]).toBe(true);
  });
});
