import { type Camera, toWorld, type Viewport } from '#/src/render/index.ts';

/** Крупнее не приближаем, пикселей CSS на клетку. */
export const MAX_SCALE = 40;

export interface World {
  width: number;
  height: number;
}

/** Масштаб, при котором карта видна целиком. */
export function fitScale(viewport: Viewport, world: World): number {
  return Math.min(viewport.width / world.width, viewport.height / world.height);
}

/** Вся карта по центру. */
export function fitCamera(viewport: Viewport, world: World): Camera {
  return { x: world.width / 2, y: world.height / 2, scale: fitScale(viewport, world) };
}

/**
 * Держит камеру в границах: не дальше всей карты, не ближе MAX_SCALE, по вертикали карта не уходит
 * с экрана, x приводится к карте.
 */
export function clampCamera(camera: Camera, viewport: Viewport, world: World): Camera {
  const min = fitScale(viewport, world);
  const scale = Math.min(Math.max(camera.scale, min), Math.max(MAX_SCALE, min));
  const half = viewport.height / 2 / scale;
  const y =
    2 * half >= world.height
      ? world.height / 2
      : Math.min(Math.max(camera.y, half), world.height - half);
  const x = ((camera.x % world.width) + world.width) % world.width;
  return { x, y, scale };
}

/** Меняет масштаб так, что точка мира под курсором остаётся под курсором. */
export function zoomAt(
  camera: Camera,
  viewport: Viewport,
  world: World,
  screenX: number,
  screenY: number,
  factor: number,
): Camera {
  const point = toWorld(camera, viewport, screenX, screenY);
  // Сначала ограничиваем масштаб, иначе у предела карта поползла бы
  const { scale } = clampCamera({ ...camera, scale: camera.scale * factor }, viewport, world);
  const x = point.x - (screenX - viewport.width / 2) / scale;
  const y = point.y - (screenY - viewport.height / 2) / scale;
  return clampCamera({ x, y, scale }, viewport, world);
}

/** Сдвиг картинки на dx, dy пикселей: карта идёт за курсором. */
export function pan(camera: Camera, viewport: Viewport, world: World, dx: number, dy: number) {
  const moved = { ...camera, x: camera.x - dx / camera.scale, y: camera.y - dy / camera.scale };
  return clampCamera(moved, viewport, world);
}
