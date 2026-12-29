/** Настройки, которые можно менять на ходу. Все значения: целые числа. */
export interface LiveSettings {
  /** Количество света, % от обычного. */
  light: number;
  /** Количество минералов, % от обычного. */
  minerals: number;
  /** Уровень моря в единицах высоты: клетка с elevation < seaLevel под водой. */
  seaLevel: number;
  /** Вероятность, что у потомка изменится один ген, %. */
  mutationChance: number;
}

/**
 * Числа правил мира. Лежат в настройках, а не в коде, чтобы подбирать баланс прогонами.
 * Недостающие поля добавляются на этапе 1 по заданию ведущего.
 */
export interface Rules {
  /** Сколько команд бот успевает за ход. */
  commandsPerTurn: number;
  /** При энергии выше этой бот делится сам. */
  divideThreshold: number;
  /** Сколько энергии стоит деление. */
  divideCost: number;
  /** Постоянная часть добычи при атаке. */
  attackGain: number;
  /** Доля энергии жертвы, которая достаётся хищнику, %. */
  attackShare: number;
  /** Потомок основывает новую семью, если его геном отличается от генома основателя больше чем на столько чисел. */
  familyDistance: number;
  /** Насколько цвет новой семьи может отойти от прежнего по каждому каналу, в обе стороны. */
  familyColorShift: number;
}

/** Всё, что задаётся до запуска. Вместе с журналом полностью определяет историю мира. */
export interface WorldConfig {
  /** Номер карты: целое от 0 до 2^32 - 1. Задаёт и рельеф, и все случайности. */
  seed: number;
  width: number;
  height: number;
  /** Сколько энергии стоит ход. */
  turnCost: number;
  /** Начальное положение ползунков. */
  live: LiveSettings;
  rules: Rules;
}

export interface Range {
  min: number;
  max: number;
}

/** Допустимые значения. Движок отвергает то, что вне пределов. Пределы уточнит этап 2. */
export const LIMITS = {
  seed: { min: 0, max: 0xffff_ffff },
  width: { min: 16, max: 1024 },
  height: { min: 16, max: 1024 },
  turnCost: { min: 0, max: 100 },
  light: { min: 0, max: 300 },
  minerals: { min: 0, max: 300 },
  seaLevel: { min: 0, max: 255 },
  mutationChance: { min: 0, max: 100 },
  meteoriteRadius: { min: 1, max: 60 },
} as const satisfies Record<string, Range>;

/** Стартовые числа из docs/PLAN.md. */
export const DEFAULT_CONFIG: WorldConfig = {
  seed: 1,
  width: 400,
  height: 240,
  turnCost: 3,
  live: { light: 100, minerals: 100, seaLevel: 128, mutationChance: 25 },
  rules: {
    commandsPerTurn: 15,
    divideThreshold: 999,
    divideCost: 150,
    attackGain: 100,
    attackShare: 50,
    familyDistance: 10,
    familyColorShift: 30,
  },
};
