import { describe, expect, it } from 'vitest';
import { toWorld } from '#/src/render/camera.ts';
import { clampCamera, fitCamera, MAX_SCALE, pan, zoomAt } from '#/src/ui/viewport.ts';

const viewport = { width: 1000, height: 600 };
const world = { width: 400, height: 240 };

describe('камера', () => {
  it('вся карта помещается по меньшей стороне и стоит по центру', () => {
    expect(fitCamera(viewport, world)).toEqual({ x: 200, y: 120, scale: 2.5 });
  });

  it('масштаб меняется относительно курсора', () => {
    const before = { x: 100, y: 120, scale: 8 };
    const after = zoomAt(before, viewport, world, 700, 200, 2);
    expect(after.scale).toBe(16);
    const was = toWorld(before, viewport, 700, 200);
    const now = toWorld(after, viewport, 700, 200);
    expect(now.x).toBeCloseTo(was.x);
    expect(now.y).toBeCloseTo(was.y);
  });

  it('отдалить дальше всей карты нельзя, приблизить есть предел', () => {
    const whole = fitCamera(viewport, world);
    expect(zoomAt(whole, viewport, world, 0, 0, 0.1).scale).toBe(2.5);
    expect(zoomAt(whole, viewport, world, 0, 0, 1000).scale).toBe(MAX_SCALE);
  });

  it('по вертикали карту не потерять', () => {
    const camera = { x: 0, y: 120, scale: 10 };
    expect(pan(camera, viewport, world, 0, 100_000).y).toBe(30);
    expect(pan(camera, viewport, world, 0, -100_000).y).toBe(210);
  });

  it('пока карта ниже экрана, она стоит по центру', () => {
    expect(clampCamera({ x: 0, y: 0, scale: 2.5 }, viewport, world).y).toBe(120);
  });

  it('по горизонтали карта идёт без края', () => {
    const camera = { x: 10, y: 120, scale: 10 };
    expect(pan(camera, viewport, world, 200, 0).x).toBe(390);
  });
});
