import type { Intervention, WorldConfig } from '#/src/engine/index.ts';
import {
  type Camera,
  type Circle,
  type ColorMode,
  cellAt,
  createRenderer,
  type Renderer,
  type Viewport,
} from '#/src/render/index.ts';
import { clampCamera, fitCamera, fitScale, pan, zoomAt } from '#/src/ui/viewport.ts';
import SimulationWorker from '#/src/worker/main.ts?worker';
import type { FromWorker, Speed, ToWorker } from '#/src/worker/protocol.ts';

/** Как часто обновляется панель, мс. */
const PANEL_MS = 200;
/** Сдвиг мыши, после которого нажатие считается перетаскиванием, пикселей. */
const DRAG_THRESHOLD = 4;
const KEY_PAN = 60;
const KEY_ZOOM = 1.25;

/** Показатели для панели. */
export interface Status {
  tick: number;
  population: number;
  families: number;
  sick: number;
  fps: number;
  ticksPerSecond: number;
  snapshotMs: number;
  deliveryMs: number;
}

export interface SessionEvents {
  ready(legend: Renderer['legend']): void;
  status(status: Status): void;
  /** Ответ на вмешательство, кроме смены настроек. */
  intervened(action: Intervention, applied: boolean): void;
  /** Прицел метеорита выключился после удара. */
  aimEnd(): void;
  /** Играть дальше нельзя. */
  failed(message: string): void;
}

export type Session = ReturnType<typeof startSession>;

type SnapshotMessage = Extract<FromWorker, { type: 'snapshot' }>;

/**
 * Один мир на экране: фоновый поток, отрисовка, камера и жесты. Живёт вне React, снимки и кадры
 * через его состояние не проходят.
 */
export function startSession(
  canvas: HTMLCanvasElement,
  config: WorldConfig,
  speed: Speed,
  events: SessionEvents,
) {
  const worker = new SimulationWorker();
  const listeners = new AbortController();
  const { signal } = listeners;
  const world = { width: config.width, height: config.height };
  let renderer: Renderer | null = null;
  let viewport: Viewport = { width: canvas.clientWidth, height: canvas.clientHeight };
  let camera: Camera | null = null;
  let mode: ColorMode = 'diet';
  let night = true;
  let aim: number | null = null;
  let currentSpeed = speed;
  let pointer: { x: number; y: number } | null = null;
  let press: { id: number; x: number; y: number; dragged: boolean } | null = null;
  let frame = 0;
  let stopped = false;

  /** Снимки, которые ещё не показаны и не возвращены потоку. */
  let pending: SnapshotMessage['snapshot'][] = [];
  let latest: Omit<Status, 'fps'> | null = null;
  const frames: number[] = [];
  const timings: { time: number; snapshotMs: number; deliveryMs: number }[] = [];

  const send = (message: ToWorker, transfer: Transferable[] = []) => {
    if (!stopped) worker.postMessage(message, transfer);
  };

  const stop = () => {
    stopped = true;
    cancelAnimationFrame(frame);
    worker.terminate();
  };

  const fail = (message: string) => {
    if (stopped) return;
    stop();
    events.failed(message);
  };

  /** Клетка, в которую сейчас смотрит прицел. Без мыши: центр экрана, пока поле в фокусе. */
  const aimedCircle = (): Circle | null => {
    if (aim === null || !camera) return null;
    const point =
      pointer ??
      (document.activeElement === canvas
        ? { x: viewport.width / 2, y: viewport.height / 2 }
        : null);
    const cell = point && cellAt(camera, viewport, world, point.x, point.y);
    return cell ? { ...cell, radius: aim } : null;
  };

  const strike = () => {
    const circle = aimedCircle();
    if (!circle || !renderer) return;
    renderer.strike(circle);
    send({ type: 'intervene', action: { type: 'meteorite', ...circle } });
    aim = null;
    events.aimEnd();
  };

  const draw = (now: number) => {
    frame = requestAnimationFrame(draw);
    if (!renderer || !camera) return;
    const snapshot = pending.at(-1);
    if (snapshot) renderer.update(snapshot);
    renderer.draw({ camera, mode, night, target: aimedCircle() }, now);
    // Буферы возвращаем после кадра: чаще, чем рисуем, снимки не нужны
    for (const shown of pending) send({ type: 'release', snapshot: shown }, [shown.buffer]);
    pending = [];
    frames.push(now);
    while (frames[0] < now - 1000) frames.shift();
  };

  worker.onerror = (event) => {
    fail(`Фоновый поток упал. ${event.message ?? ''}`);
  };
  worker.onmessageerror = () => fail('Не удалось прочитать ответ фонового потока.');
  worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
    switch (data.type) {
      case 'created':
        try {
          renderer = createRenderer(canvas, data.terrain);
        } catch (error) {
          fail(error instanceof Error ? error.message : String(error));
          return;
        }
        renderer.resize(viewport.width, viewport.height, window.devicePixelRatio);
        camera = fitCamera(viewport, world);
        events.ready(renderer.legend);
        send({ type: 'speed', speed: currentSpeed });
        frame = requestAnimationFrame(draw);
        break;
      case 'snapshot': {
        const received = performance.timeOrigin + performance.now();
        const { snapshot, timing } = data;
        const { population, families, sick } = snapshot.stats;
        const time = performance.now();
        timings.push({
          time,
          snapshotMs: timing.snapshotMs,
          deliveryMs: Math.max(0, received - timing.sentAt),
        });
        while (timings[0].time < time - 1000) timings.shift();
        latest = {
          tick: snapshot.tick,
          population,
          families,
          sick,
          ticksPerSecond: timing.ticksPerSecond,
          snapshotMs: 0,
          deliveryMs: 0,
        };
        pending.push(snapshot);
        break;
      }
      case 'intervened':
        if (data.action.type !== 'settings') events.intervened(data.action, data.applied);
        break;
      case 'failed':
        fail(data.message);
        break;
    }
  };

  const panel = setInterval(() => {
    if (!latest || stopped) return;
    const average = (name: 'snapshotMs' | 'deliveryMs') =>
      timings.reduce((sum, timing) => sum + timing[name], 0) / Math.max(1, timings.length);
    events.status({
      ...latest,
      fps: frames.length,
      ticksPerSecond: currentSpeed === 0 ? 0 : latest.ticksPerSecond,
      snapshotMs: average('snapshotMs'),
      deliveryMs: average('deliveryMs'),
    });
  }, PANEL_MS);

  const resize = new ResizeObserver(() => {
    const whole = camera && camera.scale <= fitScale(viewport, world) * 1.001;
    viewport = { width: canvas.clientWidth, height: canvas.clientHeight };
    if (!renderer || !camera) return;
    renderer.resize(viewport.width, viewport.height, window.devicePixelRatio);
    camera = whole ? fitCamera(viewport, world) : clampCamera(camera, viewport, world);
  });
  resize.observe(canvas);

  const position = (event: MouseEvent) => {
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      if (!camera) return;
      const { x, y } = position(event);
      // Колесо может считать строками, а не пикселями
      const delta =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 33 : event.deltaY;
      camera = zoomAt(camera, viewport, world, x, y, Math.exp(-delta * 0.0015));
    },
    { passive: false, signal },
  );
  canvas.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0) return;
      canvas.setPointerCapture(event.pointerId);
      press = { id: event.pointerId, ...position(event), dragged: false };
    },
    { signal },
  );
  canvas.addEventListener(
    'pointermove',
    (event) => {
      const point = position(event);
      pointer = point;
      if (!press || press.id !== event.pointerId || !camera) return;
      const dx = point.x - press.x;
      const dy = point.y - press.y;
      if (!press.dragged && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      camera = pan(camera, viewport, world, dx, dy);
      press = { ...press, ...point, dragged: true };
      canvas.classList.add('dragging');
    },
    { signal },
  );
  const release = (event: PointerEvent) => {
    if (press?.id !== event.pointerId) return;
    const clicked = !press.dragged && event.type === 'pointerup';
    press = null;
    canvas.classList.remove('dragging');
    pointer = position(event);
    if (clicked) strike();
  };
  canvas.addEventListener('pointerup', release, { signal });
  canvas.addEventListener('pointercancel', release, { signal });
  canvas.addEventListener(
    'pointerleave',
    () => {
      pointer = null;
    },
    { signal },
  );
  canvas.addEventListener(
    'keydown',
    (event) => {
      if (!camera || event.ctrlKey || event.metaKey || event.altKey) return;
      const center = [viewport.width / 2, viewport.height / 2] as const;
      const moves: Record<string, [number, number]> = {
        ArrowLeft: [KEY_PAN, 0],
        ArrowRight: [-KEY_PAN, 0],
        ArrowUp: [0, KEY_PAN],
        ArrowDown: [0, -KEY_PAN],
      };
      if (event.key in moves) {
        // Прицел с клавиатуры стоит в центре: мышь, оставшаяся над полем, ему не мешает
        pointer = null;
        camera = pan(camera, viewport, world, ...moves[event.key]);
      } else if (event.key === '+' || event.key === '=') {
        camera = zoomAt(camera, viewport, world, ...center, KEY_ZOOM);
      } else if (event.key === '-') {
        camera = zoomAt(camera, viewport, world, ...center, 1 / KEY_ZOOM);
      } else if (event.key === '0') {
        camera = fitCamera(viewport, world);
      } else if (event.key === 'Enter' && aim !== null) {
        strike();
      } else return;
      event.preventDefault();
    },
    { signal },
  );
  canvas.addEventListener(
    'webglcontextlost',
    () => fail('Браузер отобрал видеопамять, рисовать нечем. Запустите мир заново.'),
    { signal },
  );

  send({ type: 'create', config });

  return {
    setSpeed(next: Speed) {
      currentSpeed = next;
      // До ответа created поток получит скорость вместе с ним
      if (renderer) send({ type: 'speed', speed: next });
    },
    step: () => send({ type: 'step' }),
    intervene: (action: Intervention) => send({ type: 'intervene', action }),
    setMode(next: ColorMode) {
      mode = next;
    },
    setNight(next: boolean) {
      night = next;
    },
    /** Радиус прицела или null: выключить. */
    setAim(radius: number | null) {
      aim = radius;
    },
    showAll() {
      if (camera) camera = fitCamera(viewport, world);
    },
    dispose() {
      stop();
      clearInterval(panel);
      resize.disconnect();
      listeners.abort();
      renderer?.dispose();
    },
  };
}
