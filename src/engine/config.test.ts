import { expect, it } from 'vitest';
import { COMMANDS, DEFAULT_CONFIG, GENOME_LENGTH, LIMITS } from '#/src/engine/index.ts';

it('стартовые настройки целые и лежат в допустимых пределах', () => {
  const { seed, width, height, turnCost, live } = DEFAULT_CONFIG;
  for (const [name, value] of Object.entries({ seed, width, height, turnCost, ...live })) {
    const { min, max } = LIMITS[name as keyof typeof LIMITS];
    expect(Number.isInteger(value), name).toBe(true);
    expect(value, name).toBeGreaterThanOrEqual(min);
    expect(value, name).toBeLessThanOrEqual(max);
  }
});

it('коды команд не повторяются и помещаются в ген', () => {
  const codes = Object.values(COMMANDS);
  expect(new Set(codes).size).toBe(codes.length);
  for (const code of codes) {
    expect(code).toBeGreaterThanOrEqual(0);
    expect(code).toBeLessThan(GENOME_LENGTH);
  }
});
