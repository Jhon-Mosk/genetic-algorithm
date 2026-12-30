import { describe, expect, it } from 'vitest';
import {
  createEngine,
  DEFAULT_CONFIG,
  type Engine,
  type Snapshot,
  type WorldConfig,
} from '#/src/engine/index.ts';
import type { FromWorker, ToWorker } from '#/src/worker/protocol.ts';
import { Simulation, SLICE_MS } from '#/src/worker/simulation.ts';

const CONFIG: WorldConfig = { ...DEFAULT_CONFIG, width: 32, height: 16 };

/** Поток с ненастоящими часами: каждый ход мира стоит stepMs. */
function start({ stepMs = 0.1, create = true } = {}) {
  let time = 0;
  const messages: FromWorker[] = [];
  let engine: Engine | null = null;
  const simulation = new Simulation({
    post: (message) => messages.push(message),
    now: () => time,
    timeOrigin: 1000,
    createEngine: (config) => {
      const real = createEngine(config);
      const step = real.step.bind(real);
      real.step = () => {
        time += stepMs;
        step();
      };
      engine = real;
      return real;
    },
  });
  if (create) simulation.handle({ type: 'create', config: CONFIG });

  const snapshots = () => messages.flatMap((m) => (m.type === 'snapshot' ? [m] : []));
  const send = (message: ToWorker) => simulation.handle(message);
  const release = (snapshot: Snapshot) => send({ type: 'release', snapshot });
  /** Крутит поток, как таймеры, пока не пройдёт ms. */
  const pass = (ms: number) => {
    const end = time + ms;
    while (time < end) {
      const delay = simulation.run();
      if (delay === null) return;
      time = delay > 0 ? Math.min(end, time + delay) : time;
    }
    simulation.run();
  };
  return {
    simulation,
    messages,
    snapshots,
    send,
    release,
    pass,
    tick: () => engine?.tick ?? 0,
    now: () => time,
  };
}

describe('фоновый поток', () => {
  it('создаёт мир на паузе и сразу шлёт снимок хода 0', () => {
    const world = start();
    expect(world.messages.map((m) => m.type)).toEqual(['created', 'snapshot']);
    expect(world.snapshots()[0].snapshot.tick).toBe(0);
    expect(world.simulation.run()).toBeNull();
  });

  it('держит заданную скорость в среднем', () => {
    for (const speed of [10, 60, 300]) {
      const world = start();
      world.send({ type: 'speed', speed });
      world.pass(5000);
      expect(Math.abs(world.tick() - speed * 5)).toBeLessThanOrEqual(2);
    }
  });

  it('на max считает порциями и просит позвать сразу', () => {
    const world = start({ stepMs: 1 });
    world.send({ type: 'speed', speed: 'max' });
    expect(world.simulation.run()).toBe(0);
    expect(world.tick()).toBe(SLICE_MS);
  });

  it('не копит долг, когда не успевает', () => {
    const world = start({ stepMs: 50 });
    world.send({ type: 'speed', speed: 300 });
    world.pass(2000);
    const slow = world.tick();
    expect(slow).toBeLessThanOrEqual(41);
    // Одна порция не длиннее одного медленного хода
    const before = world.now();
    world.simulation.run();
    expect(world.now() - before).toBeLessThanOrEqual(50);
  });

  it('пускает по кругу два буфера и не копит очередь', () => {
    const world = start();
    world.send({ type: 'speed', speed: 'max' });
    world.pass(200);
    expect(world.snapshots()).toHaveLength(2);
    const [first, second] = world.snapshots();
    expect(first.snapshot.buffer).not.toBe(second.snapshot.buffer);
    world.release(first.snapshot);
    expect(world.snapshots()).toHaveLength(3);
    expect(world.snapshots()[2].snapshot.buffer).toBe(first.snapshot.buffer);
  });

  it('не шлёт снимок, пока мир не изменился', () => {
    const world = start();
    world.release(world.snapshots()[0].snapshot);
    world.send({ type: 'speed', speed: 0 });
    expect(world.snapshots()).toHaveLength(1);
  });

  it('делает один ход только на паузе', () => {
    const world = start();
    world.send({ type: 'step' });
    expect(world.tick()).toBe(1);
    expect(world.snapshots().at(-1)?.snapshot.tick).toBe(1);
    world.send({ type: 'speed', speed: 10 });
    world.send({ type: 'step' });
    expect(world.tick()).toBe(1);
  });

  it('применяет вмешательство на паузе и сразу шлёт снимок', () => {
    const world = start();
    world.send({ type: 'intervene', action: { type: 'settings', changes: { seaLevel: 200 } } });
    expect(world.messages.slice(-2).map((m) => m.type)).toEqual(['intervened', 'snapshot']);
    expect(world.snapshots().at(-1)?.snapshot.seaLevel).toBe(200);
  });

  it('отвечает applied: false и не шлёт снимок, если действовать не на что', () => {
    const world = start();
    const count = world.snapshots().length;
    world.send({ type: 'intervene', action: { type: 'reseed' } });
    expect(world.messages.at(-1)).toMatchObject({ type: 'intervened', applied: false });
    expect(world.snapshots()).toHaveLength(count);
  });

  it('сообщает об ошибке настроек', () => {
    const world = start({ create: false });
    world.send({ type: 'create', config: { ...CONFIG, width: 1 } });
    expect(world.messages).toHaveLength(1);
    expect(world.messages[0]).toMatchObject({ type: 'failed' });
  });

  it('после ошибки вмешательства останавливается', () => {
    const world = start();
    world.send({ type: 'speed', speed: 'max' });
    world.send({ type: 'intervene', action: { type: 'meteorite', x: -1, y: 0, radius: 5 } });
    expect(world.messages.at(-1)).toMatchObject({ type: 'failed' });
    expect(world.simulation.run()).toBeNull();
  });

  it('замеряет ходы в секунду и время отправки', () => {
    const world = start();
    world.send({ type: 'speed', speed: 60 });
    world.pass(3000);
    world.release(world.snapshots()[0].snapshot);
    const { timing } = world.snapshots().at(-1) ?? { timing: null };
    expect(timing?.ticksPerSecond).toBeGreaterThan(55);
    expect(timing?.ticksPerSecond).toBeLessThan(65);
    expect(timing?.sentAt).toBeCloseTo(1000 + world.now(), 0);
  });
});
