import { createEngine, createSnapshot, type Engine, type Snapshot } from '#/src/engine/index.ts';
import type { FromWorker, Speed, ToWorker } from '#/src/worker/protocol.ts';

/** Столько считаем подряд, потом отдаём управление, чтобы сообщения не ждали, мс. */
export const SLICE_MS = 10;
/** Отставание от заданной скорости копим не больше чем на столько, мс. */
const MAX_DEBT_MS = 100;
/** Окно замера ходов в секунду, мс. */
const RATE_WINDOW_MS = 1000;

export interface Host {
  post(message: FromWorker, transfer: ArrayBuffer[]): void;
  /** performance.now() */
  now(): number;
  /** performance.timeOrigin */
  timeOrigin: number;
  createEngine?: typeof createEngine;
}

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Логика фонового потока без self и таймеров: сообщения на входе, порции расчёта по вызову run. */
export class Simulation {
  private readonly host: Host;
  private engine: Engine | null = null;
  private speed: Speed = 0;
  /** Свободные буферы снимков. Всего их два, остальные у интерфейса. */
  private free: Snapshot[] = [];
  /** Мир изменился с последнего снимка. */
  private dirty = false;
  private broken = false;
  /** Сколько ходов пора сделать, может быть дробным. */
  private debt = 0;
  private lastRun = 0;
  private samples: { time: number; tick: number }[] = [];

  constructor(host: Host) {
    this.host = host;
  }

  handle(message: ToWorker) {
    if (this.broken) return;
    try {
      this.accept(message);
      this.flush();
    } catch (error) {
      this.fail(error);
    }
  }

  /**
   * Одна порция расчёта. Возвращает, через сколько миллисекунд позвать снова: 0 сразу,
   * null не звать, пока не придёт сообщение.
   */
  run(): number | null {
    if (this.broken || !this.engine || this.speed === 0) return null;
    try {
      const delay = this.speed === 'max' ? this.runFlat(this.engine) : this.runPaced(this.engine);
      this.sample(this.engine);
      this.flush();
      return delay;
    } catch (error) {
      this.fail(error);
      return null;
    }
  }

  private accept(message: ToWorker) {
    if (message.type === 'create') {
      const engine = (this.host.createEngine ?? createEngine)(message.config);
      const { width, height } = engine.config;
      this.engine = engine;
      this.free = [createSnapshot(width, height), createSnapshot(width, height)];
      this.dirty = true;
      this.host.post(
        { type: 'created', config: { ...engine.config }, terrain: engine.terrain },
        [],
      );
      return;
    }
    const { engine } = this;
    if (!engine) return;
    switch (message.type) {
      case 'speed':
        this.speed = message.speed;
        this.debt = 0;
        this.lastRun = this.host.now();
        this.samples = [{ time: this.lastRun, tick: engine.tick }];
        break;
      case 'step':
        if (this.speed !== 0) break;
        engine.step();
        this.dirty = true;
        break;
      case 'intervene': {
        const applied = engine.apply(message.action);
        if (applied) this.dirty = true;
        this.host.post(
          { type: 'intervened', action: message.action, applied, tick: engine.tick },
          [],
        );
        break;
      }
      case 'release':
        if (this.free.length < 2) this.free.push(message.snapshot);
        break;
    }
  }

  private runFlat(engine: Engine): number {
    const start = this.host.now();
    do this.step(engine);
    while (this.host.now() - start < SLICE_MS);
    return 0;
  }

  private runPaced(engine: Engine): number {
    const speed = this.speed as number;
    const start = this.host.now();
    const limit = Math.max(1, (speed * MAX_DEBT_MS) / 1000);
    this.debt = Math.min(limit, this.debt + ((start - this.lastRun) * speed) / 1000);
    this.lastRun = start;
    while (this.debt >= 1) {
      this.step(engine);
      this.debt--;
      if (this.host.now() - start >= SLICE_MS) break;
    }
    return this.debt >= 1 ? 0 : ((1 - this.debt) * 1000) / speed;
  }

  private step(engine: Engine) {
    engine.step();
    this.dirty = true;
  }

  private sample(engine: Engine) {
    const time = this.host.now();
    this.samples.push({ time, tick: engine.tick });
    while (this.samples.length > 2 && time - this.samples[1].time >= RATE_WINDOW_MS) {
      this.samples.shift();
    }
  }

  private ticksPerSecond(): number {
    const first = this.samples[0];
    const last = this.samples.at(-1);
    if (!first || !last || last.time <= first.time) return 0;
    return ((last.tick - first.tick) * 1000) / (last.time - first.time);
  }

  /** Отдаёт снимок, если есть что показать и куда записать. */
  private flush() {
    if (!this.engine || !this.dirty) return;
    const snapshot = this.free.pop();
    if (!snapshot) return;
    const start = this.host.now();
    this.engine.writeSnapshot(snapshot);
    const end = this.host.now();
    this.dirty = false;
    const timing = {
      ticksPerSecond: this.speed === 0 ? 0 : this.ticksPerSecond(),
      snapshotMs: end - start,
      sentAt: this.host.timeOrigin + end,
    };
    this.host.post({ type: 'snapshot', snapshot, timing }, [snapshot.buffer]);
  }

  private fail(error: unknown) {
    this.broken = true;
    this.host.post({ type: 'failed', message: reason(error) }, []);
  }
}
