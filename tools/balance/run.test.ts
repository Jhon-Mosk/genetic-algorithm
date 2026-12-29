import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '#/src/engine/index.ts';
import { applyOverrides, parseArgs, parseMaps } from '#/tools/balance/args.ts';
import { runJobs } from '#/tools/balance/pool.ts';
import { simulate } from '#/tools/balance/simulate.ts';

const small = { ...DEFAULT_CONFIG, width: 32, height: 32 };

describe('параметры', () => {
  it('разбирает ряды карт и замены чисел', () => {
    expect(parseMaps('1-3,7')).toEqual([1, 2, 3, 7]);
    const config = applyOverrides(DEFAULT_CONFIG, 'lightMax=20,light=150,turnCost=1');
    expect(config.rules.lightMax).toBe(20);
    expect(config.live.light).toBe(150);
    expect(config.turnCost).toBe(1);
    expect(() => applyOverrides(DEFAULT_CONFIG, 'нет=1')).toThrow(RangeError);
  });

  it('не даёт больше 6 потоков', () => {
    expect(() => parseArgs(['--threads', '7'])).toThrow(RangeError);
  });
});

describe('прогон', () => {
  const job = (seed: number) => ({
    config: { ...small, seed },
    ticks: 1200,
    interventions: [{ tick: 700, action: { type: 'meteorite-max' as const } }],
  });

  it('снимает замер каждые 500 ходов и на последнем', () => {
    const { samples, meteorites } = simulate(job(1));
    expect(samples.map((s) => s.tick)).toEqual([0, 500, 1000, 1200]);
    expect(meteorites).toHaveLength(1);
  });

  it('результат не зависит от числа потоков', async () => {
    const jobs = [job(1), job(2), job(3)];
    const history = async (threads: number) =>
      (await runJobs(jobs, threads)).map(({ ticksPerSecond: _, ...rest }) => rest);
    expect(await history(3)).toEqual(await history(1));
  });
});
