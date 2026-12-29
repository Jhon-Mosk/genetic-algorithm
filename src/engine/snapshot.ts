/** Что находится в клетке. */
export const CELL = { empty: 0, bot: 1, remains: 2 } as const;

/** Здоровье бота. */
export const HEALTH = { healthy: 0, sick: 1, immune: 2 } as const;

/** Порядок источников энергии в Snapshot.diet. */
export const DIET = { light: 0, minerals: 1, remains: 2, prey: 3 } as const;
export const DIET_CHANNELS = 4;
/** Каналы Snapshot.familyColor: красный, зелёный, синий, непрозрачность. */
export const COLOR_CHANNELS = 4;

/**
 * Направления 0–7: 0 вверх, дальше по часовой стрелке. Сдвиг по x и y для каждого.
 * Ось y направлена вниз.
 */
export const DIRECTION_DX = [0, 1, 1, 1, 0, -1, -1, -1] as const;
export const DIRECTION_DY = [-1, -1, 0, 1, 1, 1, 0, -1] as const;

/** Показатели мира на один ход, для графиков и подбора баланса. */
export interface WorldStats {
  /** Живых ботов. */
  population: number;
  /** Клеток с останками. */
  remains: number;
  /** Живых семей. */
  families: number;
  /** Больных ботов. */
  sick: number;
  /**
   * Сколько ботов живёт в основном за счёт каждого источника (порядок DIET). При равенстве
   * считается источник с меньшим номером. Кто ещё ничего не ел, не входит никуда.
   */
  byDiet: [light: number, minerals: number, remains: number, prey: number];
}

/**
 * Снимок мира: всё, что знает отрисовка. Отрисовка его только читает.
 *
 * Массивы лежат по клеткам, индекс: y * width + x, только daylight по столбцам. Все они смотрят в один `buffer`, поэтому
 * снимок передаётся между потоками без копирования: postMessage(snapshot, [snapshot.buffer]).
 * Отданный снимок у отправителя больше не читается; получатель возвращает его тем же способом,
 * и движок заполняет его снова.
 *
 * Поля бота в клетке без бота равны 0. Исключение: energy у останков.
 */
export interface Snapshot {
  readonly width: number;
  readonly height: number;
  readonly buffer: ArrayBuffer;

  /** Сколько ходов прошло. */
  tick: number;
  /** Текущий уровень моря, сравнивать с Terrain.elevation. */
  seaLevel: number;
  stats: WorldStats;

  /** Номер бота, 0: бота нет. За жизнь не меняется, у умерших не используется повторно. */
  readonly botId: Float64Array<ArrayBuffer>;
  /** Номер семьи, у бота всегда больше 0. */
  readonly family: Float64Array<ArrayBuffer>;
  /** Возраст в ходах. */
  readonly age: Uint32Array<ArrayBuffer>;
  /** Энергия бота или останков. */
  readonly energy: Uint16Array<ArrayBuffer>;
  readonly minerals: Uint16Array<ArrayBuffer>;
  /** Значение из CELL. */
  readonly cell: Uint8Array<ArrayBuffer>;
  /** Направление 0–7. */
  readonly direction: Uint8Array<ArrayBuffer>;
  /** Значение из HEALTH. */
  readonly health: Uint8Array<ArrayBuffer>;
  /**
   * Откуда бот получал энергию за свою жизнь: по 4 числа на клетку в порядке DIET, доля
   * 0–255. Все нули: ещё ничего не ел. Подходит как готовая текстура RGBA.
   */
  readonly diet: Uint8Array<ArrayBuffer>;
  /**
   * Цвет семьи: RGBA, по 4 числа на клетку, непрозрачность у бота всегда 255. У родственных
   * семей оттенки близкие. Подходит как готовая текстура.
   */
  readonly familyColor: Uint8Array<ArrayBuffer>;

  /** Солнце по столбцам, индекс x: 0 полночь, 255 полдень. Ночь идёт по карте волной. */
  readonly daylight: Uint8Array<ArrayBuffer>;
}

/** Рельеф. За жизнь мира не меняется, передаётся отрисовке один раз. */
export interface Terrain {
  readonly width: number;
  readonly height: number;
  /** Высота клетки 0–255, индекс: y * width + x. */
  readonly elevation: Uint8Array<ArrayBuffer>;
}

/** Байт на клетку: 2 массива по 8 байт (номера: 32 бит хватает лишь на полсуток), 1 по 4, 2 по 2, 3 по 1, diet и familyColor. */
const BYTES_PER_CELL = 2 * 8 + 4 + 2 * 2 + 3 + DIET_CHANNELS + COLOR_CHANNELS;

/** Создаёт пустой снимок. Движок заполняет его через Engine.writeSnapshot. */
export function createSnapshot(width: number, height: number): Snapshot {
  const cells = width * height;
  const buffer = new ArrayBuffer(cells * BYTES_PER_CELL + width);
  // Сначала широкие типы: иначе начало массива не попадёт на границу 8, 4 или 2 байт.
  let offset = 0;
  const take = (bytes: number) => {
    const start = offset;
    offset += bytes;
    return start;
  };
  return {
    width,
    height,
    buffer,
    tick: 0,
    seaLevel: 0,
    stats: { population: 0, remains: 0, families: 0, sick: 0, byDiet: [0, 0, 0, 0] },
    botId: new Float64Array(buffer, take(cells * 8), cells),
    family: new Float64Array(buffer, take(cells * 8), cells),
    age: new Uint32Array(buffer, take(cells * 4), cells),
    energy: new Uint16Array(buffer, take(cells * 2), cells),
    minerals: new Uint16Array(buffer, take(cells * 2), cells),
    cell: new Uint8Array(buffer, take(cells), cells),
    direction: new Uint8Array(buffer, take(cells), cells),
    health: new Uint8Array(buffer, take(cells), cells),
    diet: new Uint8Array(buffer, take(cells * DIET_CHANNELS), cells * DIET_CHANNELS),
    familyColor: new Uint8Array(buffer, take(cells * COLOR_CHANNELS), cells * COLOR_CHANNELS),
    daylight: new Uint8Array(buffer, take(width), width),
  };
}
