import type { Intervention, Snapshot, Terrain, WorldConfig } from '#/src/engine/index.ts';

/** Ходов в секунду: 0 пауза, 'max' сколько успеет. */
export type Speed = number | 'max';

/**
 * Интерфейс → фоновый поток. Один поток считает один мир: для нового мира старый поток
 * останавливают через terminate() и создают следующий.
 */
export type ToWorker =
  /** Первое сообщение, ровно одно. Мир создаётся на паузе. */
  | { type: 'create'; config: WorldConfig }
  | { type: 'speed'; speed: Speed }
  /** Один ход на паузе. */
  | { type: 'step' }
  | { type: 'intervene'; action: Intervention }
  /**
   * Снимок показан, его буфер (в списке передачи) снова свободен. Новый снимок поток шлёт, только
   * когда есть свободный буфер и мир изменился, поэтому очередь снимков не растёт.
   */
  | { type: 'release'; snapshot: Snapshot };

/** Замеры для строки скорости и контрольной точки из docs/PLAN.md. */
export interface Timing {
  /** Ходов в секунду за последнюю секунду. */
  ticksPerSecond: number;
  /** Сколько миллисекунд заняла запись этого снимка. */
  snapshotMs: number;
  /** Когда снимок отправлен: performance.timeOrigin + performance.now(). */
  sentAt: number;
}

/** Фоновый поток → интерфейс. */
export type FromWorker =
  /** Мир создан. Сразу за этим приходит снимок хода 0. */
  | { type: 'created'; config: WorldConfig; terrain: Terrain }
  /** Буфер в списке передачи: интерфейс обязан вернуть его сообщением release. */
  | { type: 'snapshot'; snapshot: Snapshot; timing: Timing }
  /** Ответ на intervene. applied: false, если действовать было не на что. */
  | { type: 'intervened'; action: Intervention; applied: boolean; tick: number }
  /** Настройки или вмешательство вне пределов, сбой расчёта. Текст для человека. */
  | { type: 'failed'; message: string };
