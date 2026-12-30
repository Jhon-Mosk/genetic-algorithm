export interface Timers {
  /** Позвать как можно скорее, но после уже ждущих сообщений. */
  soon(callback: () => void): void;
  /** Позвать через ms миллисекунд. Возвращает отмену. */
  later(callback: () => void, ms: number): () => void;
}

/**
 * Крутит run, пока тот просит продолжения. Возвращает wake: разбудить после сообщения. Цепочка
 * вызовов всегда одна, сколько бы раз ни будили.
 */
export function createLoop(run: () => number | null, timers: Timers): () => void {
  let queued = false;
  let cancel: (() => void) | null = null;

  const soon = () => {
    queued = true;
    timers.soon(turn);
  };
  const turn = () => {
    queued = false;
    cancel = null;
    const delay = run();
    if (delay === null) return;
    if (delay <= 0) soon();
    else cancel = timers.later(turn, delay);
  };

  return () => {
    if (queued) return;
    cancel?.();
    cancel = null;
    soon();
  };
}
