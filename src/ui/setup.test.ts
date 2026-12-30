import { describe, expect, it } from 'vitest';
import { createEngine, DEFAULT_CONFIG } from '#/src/engine/index.ts';
import {
  applyPreset,
  checkForm,
  DEFAULT_FORM,
  matchesPreset,
  PRESETS,
  randomize,
  SIZES,
  type Size,
} from '#/src/ui/setup.ts';

describe('наборы настроек', () => {
  it('каждый набор на каждом размере принимает движок', () => {
    for (const { changes } of PRESETS) {
      for (const size of Object.keys(SIZES) as Size[]) {
        const { config } = checkForm(applyPreset({ ...DEFAULT_FORM, size }, changes));
        expect(config).not.toBeNull();
        if (config) expect(() => createEngine(config)).not.toThrow();
      }
    }
  });

  it('обычный мир совпадает со стартовыми числами движка', () => {
    expect(checkForm(DEFAULT_FORM).config).toEqual(DEFAULT_CONFIG);
  });

  it('набор меняет только свои числа и не трогает номер карты и размер', () => {
    const form = applyPreset({ ...DEFAULT_FORM, seed: '77', size: 'small' }, { seaLevel: 150 });
    expect(checkForm(form).config).toMatchObject({
      seed: 77,
      width: 200,
      turnCost: 3,
      live: { seaLevel: 150, light: 100, minerals: 100, mutationChance: 25 },
    });
    expect(matchesPreset(form, { seaLevel: 150 })).toBe(true);
    expect(matchesPreset(form, {})).toBe(false);
  });
});

describe('случайные настройки', () => {
  it('меняют номер карты и все числа, размер не трогают', () => {
    const form = randomize({ ...DEFAULT_FORM, size: 'small' }, () => 0.999_999_999_99);
    expect(form).toEqual({
      size: 'small',
      seed: '4294967295',
      seaLevel: '150',
      light: '200',
      minerals: '250',
      mutationChance: '90',
      turnCost: '5',
    });
    expect(randomize(form, () => 0)).toMatchObject({ seed: '0', seaLevel: '100', turnCost: '1' });
  });

  it('всегда проходят проверку полей', () => {
    for (let i = 0; i < 200; i++) {
      expect(checkForm(randomize(DEFAULT_FORM)).config).not.toBeNull();
    }
  });
});

describe('проверка полей до запуска', () => {
  it('отвергает пустое, дробное, отрицательное и за пределами', () => {
    for (const bad of ['', ' ', '1.5', '-1', '1e2', '301', 'сто']) {
      const { errors, config } = checkForm({ ...DEFAULT_FORM, light: bad });
      expect(errors.light, bad).toBe('Нужно целое число от 0 до 300');
      expect(config).toBeNull();
    }
  });

  it('принимает границы', () => {
    expect(checkForm({ ...DEFAULT_FORM, seed: '4294967295', light: '0' }).errors).toEqual({});
  });
});
