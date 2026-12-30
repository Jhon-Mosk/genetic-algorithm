import { DEFAULT_CONFIG, LIMITS, type Range, type WorldConfig } from '#/src/engine/index.ts';

export const SIZES = {
  small: { label: 'Маленький 200×120', width: 200, height: 120 },
  normal: { label: 'Обычный 400×240', width: 400, height: 240 },
  large: { label: 'Большой 600×360', width: 600, height: 360 },
} as const;
export type Size = keyof typeof SIZES;

export const NUMBER_FIELDS = [
  { name: 'seed', label: 'Номер карты', range: LIMITS.seed },
  { name: 'seaLevel', label: 'Уровень моря', range: LIMITS.seaLevel },
  { name: 'light', label: 'Свет, %', range: LIMITS.light },
  { name: 'minerals', label: 'Минералы, %', range: LIMITS.minerals },
  { name: 'mutationChance', label: 'Частота мутаций, %', range: LIMITS.mutationChance },
  { name: 'turnCost', label: 'Цена хода, энергии', range: LIMITS.turnCost },
] as const;
export type NumberField = (typeof NUMBER_FIELDS)[number]['name'];

/** Поля до запуска как их набрал человек: текстом. */
export type Form = Record<NumberField, string> & { size: Size };

type Settings = Partial<WorldConfig['live'] & { turnCost: number }>;

export const PRESETS: readonly { name: string; changes: Settings }[] = [
  { name: 'Обычный мир', changes: {} },
  { name: 'Архипелаг', changes: { seaLevel: 150 } },
  { name: 'Тусклое солнце', changes: { light: 60, minerals: 200 } },
  { name: 'Бурные мутации', changes: { mutationChance: 90 } },
  { name: 'Суровый мир', changes: { turnCost: 5 } },
];

const settingsOf = (changes: Settings) => ({
  ...DEFAULT_CONFIG.live,
  turnCost: DEFAULT_CONFIG.turnCost,
  ...changes,
});

/** Заполняет поля набором. Номер карты и размер остаются выбранными. */
export function applyPreset(form: Form, changes: Settings): Form {
  const settings = settingsOf(changes);
  return {
    ...form,
    seaLevel: String(settings.seaLevel),
    light: String(settings.light),
    minerals: String(settings.minerals),
    mutationChance: String(settings.mutationChance),
    turnCost: String(settings.turnCost),
  };
}

/** Откуда берутся случайные числа. Уже, чем LIMITS: у пределов жизнь гаснет сразу. */
export const RANDOM_RANGES: Readonly<Record<NumberField, Range>> = {
  seed: LIMITS.seed,
  seaLevel: { min: 100, max: 150 },
  light: { min: 60, max: 200 },
  minerals: { min: 50, max: 250 },
  mutationChance: { min: 5, max: 90 },
  turnCost: { min: 1, max: 5 },
};

/** Случайные номер карты и все числа. Размер остаётся выбранным: от него зависит скорость. */
export function randomize(form: Form, random: () => number = Math.random): Form {
  const next = { ...form };
  for (const { name } of NUMBER_FIELDS) {
    const { min, max } = RANDOM_RANGES[name];
    next[name] = String(min + Math.floor(random() * (max - min + 1)));
  }
  return next;
}

export function matchesPreset(form: Form, changes: Settings): boolean {
  const filled = applyPreset(form, changes);
  return NUMBER_FIELDS.every(({ name }) => filled[name] === form[name]);
}

export const DEFAULT_FORM: Form = applyPreset(
  {
    size: 'normal',
    seed: String(DEFAULT_CONFIG.seed),
    seaLevel: '',
    light: '',
    minerals: '',
    mutationChance: '',
    turnCost: '',
  },
  {},
);

/** Проверяет поля. config есть, только если ошибок нет. */
export function checkForm(form: Form): {
  errors: Partial<Record<NumberField, string>>;
  config: WorldConfig | null;
} {
  const errors: Partial<Record<NumberField, string>> = {};
  const values = {} as Record<NumberField, number>;
  for (const { name, range } of NUMBER_FIELDS) {
    const text = form[name].trim();
    const value = Number(text);
    if (!/^\d+$/.test(text) || value < range.min || value > range.max) {
      errors[name] = `Нужно целое число от ${range.min} до ${range.max}`;
    }
    values[name] = value;
  }
  if (Object.keys(errors).length > 0) return { errors, config: null };
  const { width, height } = SIZES[form.size];
  const { seed, turnCost, ...live } = values;
  return { errors, config: { ...DEFAULT_CONFIG, seed, width, height, turnCost, live } };
}
