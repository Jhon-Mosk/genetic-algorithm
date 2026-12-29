import type { LiveSettings, WorldConfig } from '#/src/engine/config.ts';

const NOON = 255;

/** Солнце в столбце: 0 полночь, 255 полдень. На ходу 0 полдень в середине, ночь идёт вправо. */
export function sunAt(x: number, width: number, tick: number, dayLength: number): number {
  const half = width * dayLength;
  const period = 2 * half;
  const shift = 2 * (x - Math.floor(width / 2)) * dayLength - 2 * width * (tick % dayLength);
  const wrapped = ((shift % period) + period) % period;
  // 0 в полночь, 1 в полдень. Дальше сглаживание вместо синуса: синус в браузерах разный
  const t = 1 - Math.min(wrapped, period - wrapped) / half;
  return Math.round(NOON * t * t * (3 - 2 * t));
}

/** Свет и минералы по клеткам. Дробные доли сводятся к одному делению, как требуют правила. */
export class Environment {
  readonly elevation: Uint8Array;
  readonly sun: Uint8Array;
  private readonly config: WorldConfig;
  /** Множитель света по высоте клетки, без солнца. */
  private readonly lightByElevation = new Float64Array(256);
  /** Минералов за ход по высоте клетки. */
  private readonly mineralsByElevation = new Float64Array(256);
  /** Множитель света по столбцу: доля света, умноженная на 100 * NOON. */
  private readonly lightByColumn: Float64Array;
  private readonly lightDivisor: number;

  constructor(config: WorldConfig, elevation: Uint8Array) {
    this.config = config;
    this.elevation = elevation;
    this.sun = new Uint8Array(config.width);
    this.lightByColumn = new Float64Array(config.width);
    this.lightDivisor = config.rules.lightRange * 100 * 100 * NOON;
  }

  applySettings(live: LiveSettings) {
    const { lightMax, lightRange, mineralMax, mineralRange } = this.config.rules;
    for (let elevation = 0; elevation < 256; elevation++) {
      const above = elevation - live.seaLevel;
      const depth = -above;
      this.lightByElevation[elevation] =
        above >= 0 && above < lightRange ? lightMax * (lightRange - above) * live.light : 0;
      this.mineralsByElevation[elevation] =
        depth >= 1 && depth <= mineralRange
          ? Math.ceil(
              (mineralMax * (mineralRange - depth + 1) * live.minerals) / (mineralRange * 100),
            )
          : 0;
    }
  }

  setTick(tick: number) {
    const { width, rules } = this.config;
    for (let x = 0; x < width; x++) {
      const sun = sunAt(x, width, tick, rules.dayLength);
      this.sun[x] = sun;
      this.lightByColumn[x] = rules.nightLight * NOON + (100 - rules.nightLight) * sun;
    }
  }

  /** Сколько энергии даст фотосинтез сейчас. */
  light(cell: number, column: number): number {
    return Math.floor(
      (this.lightByElevation[this.elevation[cell]] * this.lightByColumn[column]) /
        this.lightDivisor,
    );
  }

  /** Свет без учёта дня и ночи. */
  noonLight(cell: number): number {
    return Math.floor(
      (this.lightByElevation[this.elevation[cell]] * 100 * NOON) / this.lightDivisor,
    );
  }

  /** Сколько минералов копится за ход. */
  minerals(cell: number): number {
    return this.mineralsByElevation[this.elevation[cell]];
  }
}
