import { DIET } from '#/src/engine/index.ts';
import type { Sample, WorldResult } from '#/tools/balance/simulate.ts';

/** Пороги из docs/tasks/2-balance.md. */
export const TARGET = {
  maps: 10,
  ticks: 50_000,
  predatorShare: 0.03,
  predatorCount: 30,
  predatorMaps: 5,
  fastPopulation: 1000,
  fastTick: 3000,
  fastMaps: 8,
  populationMin: 3000,
  populationMax: 15_000,
  ticksPerSecond: 300,
  dominantShare: 0.85,
  diverseMaps: 7,
  infectedShare: 0.05,
  infectedMaps: 6,
} as const;

export interface MapSummary {
  map: number;
  /** Жизнь держалась до последнего хода. */
  alive: boolean;
  /** Первый замер с тысячей ботов или null. */
  thousandAt: number | null;
  /** Средняя и наименьшая численность во второй половине прогона. */
  meanPopulation: number;
  minPopulation: number;
  /** Средние за вторую половину доли ботов по основному источнику, в порядке DIET. */
  dietShare: [light: number, minerals: number, remains: number, prey: number];
  /** Среднее число хищников во второй половине. */
  meanPredators: number;
  meanFamilies: number;
  predators: boolean;
  /** Ни один источник не занимает больше порога. У вымершего мира: false. */
  diverse: boolean;
  /** Доля переболевших от числа ботов в начале эпидемии, null: эпидемии не было. */
  infectedShare: number | null;
  meteorite: boolean;
  ticksPerSecond: number;
}

const mean = (values: number[]) =>
  values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;

export function summarize(result: WorldResult): MapSummary {
  const { samples, ticks, epidemics } = result;
  const last = samples[samples.length - 1];
  const half = samples.filter((sample) => sample.tick >= ticks / 2);
  const share = (sample: Sample, source: number) =>
    sample.population === 0 ? 0 : sample.byDiet[source] / sample.population;
  const dietShare = Object.values(DIET).map((source) =>
    mean(half.map((sample) => share(sample, source))),
  ) as MapSummary['dietShare'];
  const meanPredators = mean(half.map((sample) => sample.byDiet[DIET.prey]));
  const meanPopulation = mean(half.map((sample) => sample.population));
  const alive = last.tick === ticks && last.population > 0;

  return {
    map: result.map,
    alive,
    thousandAt: samples.find((s) => s.population >= TARGET.fastPopulation)?.tick ?? null,
    meanPopulation,
    minPopulation: Math.min(...half.map((sample) => sample.population)),
    dietShare,
    meanPredators,
    meanFamilies: mean(half.map((sample) => sample.families)),
    predators:
      dietShare[DIET.prey] >= TARGET.predatorShare && meanPredators >= TARGET.predatorCount,
    diverse: meanPopulation > 0 && dietShare.every((value) => value <= TARGET.dominantShare),
    infectedShare:
      epidemics.length === 0 || epidemics[0].population === 0
        ? null
        : epidemics[0].infected / epidemics[0].population,
    meteorite: result.meteorites.length > 0,
    ticksPerSecond: result.ticksPerSecond,
  };
}

export interface Verdict {
  criterion: number;
  title: string;
  /** null: по этому прогону судить нельзя. */
  passed: boolean | null;
  detail: string;
}

/**
 * Итог по критериям. Окончательный только на 10 картах и 50 000 ходах. Критерии 1–5 считаются по
 * прогону без вмешательств, 6 и 7 по прогонам с эпидемией и метеоритом.
 */
export function judge(maps: readonly MapSummary[], ticks: number, intervened: boolean): Verdict[] {
  const total = maps.length;
  const full = total === TARGET.maps && ticks >= TARGET.ticks;
  const count = (test: (summary: MapSummary) => boolean) => maps.filter(test).length;
  const verdicts: Verdict[] = [];
  const add = (criterion: number, title: string, ok: boolean, detail: string, known = full) =>
    verdicts.push({ criterion, title, passed: known ? ok : null, detail });

  const alive = count((s) => s.alive);
  const clean = full && !intervened;
  add(1, 'жизнь до конца', alive === total, `${alive} из ${total}`, clean);
  const predators = count((s) => s.predators);
  add(2, 'хищники', predators >= TARGET.predatorMaps, `${predators} из ${total}`, clean);
  const fast = count((s) => s.thousandAt !== null && s.thousandAt <= TARGET.fastTick);
  add(3, '1000 ботов к ходу 3000', fast >= TARGET.fastMaps, `${fast} из ${total}`, total === 10);

  const population = mean(maps.map((s) => s.meanPopulation));
  const slowest = Math.min(...maps.map((s) => s.ticksPerSecond));
  add(
    4,
    'численность и скорость',
    population >= TARGET.populationMin &&
      population <= TARGET.populationMax &&
      slowest >= TARGET.ticksPerSecond,
    `в среднем ${Math.round(population)}, медленнее всего ${Math.round(slowest)} ходов/с`,
    clean,
  );
  const diverse = count((s) => s.diverse);
  add(5, 'разнообразие', diverse >= TARGET.diverseMaps, `${diverse} из ${total}`, clean);

  const sickened = maps.filter((s) => s.infectedShare !== null);
  if (sickened.length > 0) {
    const enough = count((s) => (s.infectedShare ?? 0) >= TARGET.infectedShare);
    add(
      6,
      'эпидемия',
      enough >= TARGET.infectedMaps && alive === total,
      `заболело ≥5% на ${enough} из ${total}, жизнь на ${alive}`,
      total === TARGET.maps,
    );
  }
  if (maps.some((s) => s.meteorite)) {
    add(7, 'метеорит', alive === total, `жизнь на ${alive} из ${total}`, total === TARGET.maps);
  }
  return verdicts;
}
