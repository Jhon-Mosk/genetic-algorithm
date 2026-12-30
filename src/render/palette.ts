import type { ColorMode, LegendItem } from '#/src/render/renderer.ts';

export type Rgb = readonly [number, number, number];

/** Цвета отрисовки: их берут и шейдер, и подписи. */
export const PALETTE = {
  background: [16, 17, 21],
  seaShallow: [44, 97, 128],
  seaDeep: [10, 26, 54],
  landLow: [116, 102, 66],
  landHigh: [56, 53, 48],
  remains: [176, 168, 156],
  sick: [255, 20, 230],
  dietNone: [222, 222, 222],
  dietLight: [92, 225, 70],
  dietMinerals: [85, 185, 255],
  dietRemains: [255, 170, 35],
  dietPrey: [250, 62, 52],
} as const satisfies Record<string, Rgb>;

/** Опорные цвета шкал, равномерно от начала к концу. */
export const ENERGY_STOPS: readonly Rgb[] = [
  [170, 60, 150],
  [240, 90, 60],
  [255, 190, 40],
  [255, 252, 200],
];
export const AGE_STOPS: readonly Rgb[] = [
  [240, 255, 130],
  [60, 225, 160],
  [90, 170, 255],
  [200, 100, 255],
];

/** Энергия, с которой цвет больше не меняется. */
export const ENERGY_FULL = 600;
/** Возраст, с которого цвет больше не меняется. Шкала логарифмическая: молодых большинство. */
export const AGE_FULL = 2000;

const css = ([red, green, blue]: Rgb) => `rgb(${red} ${green} ${blue})`;

/** Значение шкалы возраста в долях t от 0 до 1. */
const ageAt = (t: number) => Math.round(Math.expm1(t * Math.log1p(AGE_FULL)));

const SICK: LegendItem = { label: 'больной', color: css(PALETTE.sick) };

export const LEGEND: Readonly<Record<ColorMode, readonly LegendItem[]>> = {
  diet: [
    { label: 'свет', color: css(PALETTE.dietLight) },
    { label: 'минералы', color: css(PALETTE.dietMinerals) },
    { label: 'останки', color: css(PALETTE.dietRemains) },
    { label: 'добыча', color: css(PALETTE.dietPrey) },
    { label: 'ещё не ел', color: css(PALETTE.dietNone) },
    SICK,
  ],
  family: [
    { label: 'у семьи свой цвет,', color: 'rgb(120 200 160)' },
    { label: 'у родни похожий', color: 'rgb(140 190 200)' },
    SICK,
  ],
  energy: [
    ...ENERGY_STOPS.map((stop, i) => {
      const value = Math.round((ENERGY_FULL * i) / (ENERGY_STOPS.length - 1));
      return {
        label: i === ENERGY_STOPS.length - 1 ? `${value} и больше` : `${value}`,
        color: css(stop),
      };
    }),
    SICK,
  ],
  age: [
    ...AGE_STOPS.map((stop, i) => {
      const value = ageAt(i / (AGE_STOPS.length - 1));
      return {
        label: i === AGE_STOPS.length - 1 ? `${value} ходов и старше` : `${value}`,
        color: css(stop),
      };
    }),
    SICK,
  ],
};
