import type { LiveSettings, WorldConfig } from '#/src/engine/config.ts';
import type { Snapshot, Terrain, WorldStats } from '#/src/engine/snapshot.ts';

/** Вмешательство человека. Обычный объект из чисел и строк: годится для JSON и postMessage. */
export type Intervention =
  | { type: 'settings'; changes: Partial<LiveSettings> }
  | { type: 'meteorite'; x: number; y: number; radius: number }
  | { type: 'epidemic' }
  /** Заселить заново. Работает, только если живых ботов нет. */
  | { type: 'reseed' };

export interface JournalEntry {
  /** Сколько ходов прошло к моменту вмешательства. */
  tick: number;
  action: Intervention;
}

/** Полные сведения о боте для карточки. Копия: на движок не влияет. */
export interface BotDetails {
  id: number;
  x: number;
  y: number;
  direction: number;
  energy: number;
  minerals: number;
  age: number;
  family: number;
  /** Значение из HEALTH. */
  health: number;
  /** Доли 0–255 в порядке DIET. */
  diet: [light: number, minerals: number, remains: number, prey: number];
  genome: Uint8Array<ArrayBuffer>;
  /** Указатель текущей команды в геноме. */
  pointer: number;
}

export interface Engine {
  readonly config: Readonly<WorldConfig>;
  readonly terrain: Terrain;
  /** Сколько ходов прошло. */
  readonly tick: number;
  /** Все принятые вмешательства по порядку. Записи заморожены: историю задним числом не изменить. */
  readonly journal: readonly JournalEntry[];

  /** Один ход мира: каждый живой бот ходит по разу. */
  step(): void;

  /**
   * Применяет вмешательство сразу, между ходами, и дописывает его в журнал. Значения вне LIMITS
   * или координаты вне поля: ошибка RangeError, мир и журнал не меняются. Возвращает false и не
   * пишет в журнал, если действовать не на что (эпидемия без ботов, заселение живого мира).
   */
  apply(action: Intervention): boolean;

  /** Записывает мир в снимок того же размера. Состояние мира не меняет. */
  writeSnapshot(target: Snapshot): void;

  stats(): WorldStats;

  /** Бот по номеру из снимка или null, если он умер. */
  inspect(botId: number): BotDetails | null;
}

/** Создаёт мир на ходу 0: рельеф и первый бот. Настройки вне LIMITS: ошибка RangeError. */
export type CreateEngine = (config: WorldConfig) => Engine;
