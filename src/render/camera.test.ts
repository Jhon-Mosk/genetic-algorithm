import { describe, expect, it } from 'vitest';
import { cellAt } from '#/src/render/camera.ts';

const VIEWPORT = { width: 100, height: 60 };
const WORLD = { width: 40, height: 20 };

describe('клетка под курсором', () => {
  const camera = { x: 20, y: 10, scale: 10 };

  it('в центре холста лежит точка камеры', () => {
    expect(cellAt(camera, VIEWPORT, WORLD, 50, 30)).toEqual({ x: 20, y: 10 });
    expect(cellAt(camera, VIEWPORT, WORLD, 49, 29)).toEqual({ x: 19, y: 9 });
  });

  it('по горизонтали карта замкнута', () => {
    expect(cellAt({ ...camera, x: 0 }, VIEWPORT, WORLD, 45, 30)).toEqual({ x: 39, y: 10 });
    expect(cellAt({ ...camera, x: -80 }, VIEWPORT, WORLD, 50, 30)).toEqual({ x: 0, y: 10 });
    expect(cellAt({ ...camera, x: 40 }, VIEWPORT, WORLD, 50, 30)).toEqual({ x: 0, y: 10 });
  });

  it('выше и ниже карты клеток нет', () => {
    expect(cellAt({ ...camera, y: 0 }, VIEWPORT, WORLD, 50, 29)).toBeNull();
    expect(cellAt({ ...camera, y: 20 }, VIEWPORT, WORLD, 50, 30)).toBeNull();
  });
});
