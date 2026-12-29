/**
 * Генератор случайных чисел sfc32: только 32-битные целые, поэтому одинаков во всех браузерах.
 * Разные `stream` при одном seed дают независимые последовательности.
 */
export class Random {
  private a: number;
  private b: number;
  private c: number;
  private counter = 1;

  constructor(seed: number, stream: number) {
    this.a = seed | 0;
    this.b = stream | 0;
    this.c = 0x9e37_79b9 | 0;
    // Близкие seed расходятся только после нескольких перемешиваний
    for (let i = 0; i < 16; i++) this.next();
  }

  /** Целое от 0 до 2^32 - 1. */
  private next(): number {
    const result = (this.a + this.b + this.counter) | 0;
    this.counter = (this.counter + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (((this.c << 21) | (this.c >>> 11)) + result) | 0;
    return result >>> 0;
  }

  /** Целое от 0 до limit - 1. */
  below(limit: number): number {
    return Math.floor((this.next() * limit) / 0x1_0000_0000);
  }

  /** «Шанс N%» из правил. */
  chance(percent: number): boolean {
    return this.below(100) < percent;
  }
}

/** Номера последовательностей для Random. */
export const STREAM = { history: 1, terrain: 2 } as const;
