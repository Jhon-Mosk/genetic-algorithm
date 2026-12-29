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
 * Как они работают: docs/RULES.md. Все значения целые.
 */
export interface Rules {
  /** Энергия первого бота. */
  startEnergy: number;
  /** Сколько команд бот успевает за ход. */
  commandsPerTurn: number;
  /** Больше минералов бот не накопит. */
  maxMinerals: number;
  /** Энергия фотосинтеза у самого берега в полдень. */
  lightMax: number;
  /** На сколько единиц высоты от моря хватает света. */
  lightRange: number;
  /** За сколько ходов ночь обходит карту. */
  dayLength: number;
  /** Сколько света остаётся в полночь, %. */
  nightLight: number;
  /** Минералов за ход у самого берега. */
  mineralMax: number;
  /** До какой глубины есть минералы. */
  mineralRange: number;
  /** Энергия из одного минерала. */
  mineralEnergy: number;
  /** Сколько минералов бот перерабатывает за раз. */
  digestPortion: number;
  /** При энергии выше этой бот делится сам. */
  divideThreshold: number;
  /** Сколько энергии стоит деление. */
  divideCost: number;
  /** Сколько энергии стоит укус, даже мимо. */
  eatCost: number;
  /** Постоянная часть добычи при атаке. */
  attackGain: number;
  /** Доля энергии жертвы, которая достаётся хищнику, %. */
  attackShare: number;
  /** Сколько энергии хищник тратит, чтобы пробить один минерал брони. */
  armorCost: number;
  /** Сколько энергии стоит атака на геном. */
  genomeAttackCost: number;
  /** Какую долю бот отдаёт соседу командой give, %. */
  giveShare: number;
  /** Энергия свежих останков. */
  remainsEnergy: number;
  /** Сколько энергии останки теряют за ход. */
  remainsDecay: number;
  /** Потомок основывает новую семью, если отличается от основателя больше чем на столько генов. */
  familyDistance: number;
  /** Насколько цвет новой семьи может отойти от прежнего по каждому каналу, в обе стороны. */
  familyColorShift: number;
  /** Сколько ботов заболевает сразу в начале эпидемии. */
  epidemicStart: number;
  /** Сколько ходов длится болезнь. */
  sickTurns: number;
  /** Сколько энергии болезнь отнимает за ход. */
  sickCost: number;
  /** Болезнь переходит на соседа, если геномы отличаются не больше чем на столько генов. */
  infectionDistance: number;
  /** Вероятность заразить соседа за ход, %. */
  infectionChance: number;
  /** Ширина края удара, где остаются останки, % радиуса. */
  meteoriteRim: number;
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

/** Допустимые значения. Движок отвергает то, что вне пределов. */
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
  /** Любое число из Rules. */
  rule: { min: 0, max: 1_000_000 },
  /** Числа из Rules, которые задают долю или вероятность. */
  rulePercent: { min: 0, max: 100 },
} as const satisfies Record<string, Range>;

/** Стартовые числа. Подобраны прогонами `pnpm balance`. */
export const DEFAULT_CONFIG: WorldConfig = {
  seed: 1,
  width: 400,
  height: 240,
  turnCost: 3,
  live: { light: 100, minerals: 100, seaLevel: 128, mutationChance: 25 },
  rules: {
    startEnergy: 990,
    commandsPerTurn: 15,
    maxMinerals: 999,
    lightMax: 20,
    lightRange: 60,
    dayLength: 400,
    nightLight: 30,
    mineralMax: 3,
    mineralRange: 30,
    mineralEnergy: 4,
    digestPortion: 100,
    divideThreshold: 500,
    divideCost: 150,
    eatCost: 4,
    attackGain: 100,
    attackShare: 50,
    armorCost: 2,
    genomeAttackCost: 10,
    giveShare: 25,
    remainsEnergy: 100,
    remainsDecay: 1,
    familyDistance: 10,
    familyColorShift: 30,
    epidemicStart: 30,
    sickTurns: 60,
    sickCost: 6,
    infectionDistance: 8,
    infectionChance: 20,
    meteoriteRim: 25,
  },
};
