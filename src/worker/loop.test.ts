import { describe, expect, it } from 'vitest';
import { createLoop } from '#/src/worker/loop.ts';

describe('цикл фонового потока', () => {
  it('держит одну цепочку вызовов, сколько бы его ни будили', () => {
    const soon: (() => void)[] = [];
    const later: { callback: () => void; cancelled: boolean }[] = [];
    const delays = [0, 5, null];
    let runs = 0;
    const wake = createLoop(() => delays[runs++] ?? null, {
      soon: (callback) => soon.push(callback),
      later: (callback) => {
        const timer = { callback, cancelled: false };
        later.push(timer);
        return () => {
          timer.cancelled = true;
        };
      },
    });

    wake();
    wake();
    expect(soon).toHaveLength(1);
    soon.shift()?.();
    expect(soon).toHaveLength(1);
    soon.shift()?.();
    expect(later).toHaveLength(1);
    wake();
    expect(later[0].cancelled).toBe(true);
    expect(soon).toHaveLength(1);
    soon.shift()?.();
    expect(runs).toBe(3);
    expect(soon).toHaveLength(0);
  });
});
