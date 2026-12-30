import { createLoop } from '#/src/worker/loop.ts';
import type { ToWorker } from '#/src/worker/protocol.ts';
import { Simulation } from '#/src/worker/simulation.ts';

const scope = self as unknown as DedicatedWorkerGlobalScope;

// У MessageChannel, в отличие от setTimeout, нет минимальной задержки в 4 мс
const channel = new MessageChannel();
let pending: (() => void) | null = null;
channel.port1.onmessage = () => pending?.();

const simulation = new Simulation({
  post: (message, transfer) => scope.postMessage(message, transfer),
  now: () => performance.now(),
  timeOrigin: performance.timeOrigin,
});

const wake = createLoop(() => simulation.run(), {
  soon: (callback) => {
    pending = callback;
    channel.port2.postMessage(null);
  },
  later: (callback, ms) => {
    const timer = setTimeout(callback, ms);
    return () => clearTimeout(timer);
  },
});

scope.onmessage = (event: MessageEvent<ToWorker>) => {
  simulation.handle(event.data);
  wake();
};
