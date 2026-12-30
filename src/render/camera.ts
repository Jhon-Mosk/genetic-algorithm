/** Куда смотрит экран. По горизонтали мир замкнут: x любой, карта повторяется. */
export interface Camera {
  /** Точка мира в центре холста, в клетках. Центр клетки (0, 0) это точка (0.5, 0.5). */
  x: number;
  y: number;
  /** Пикселей CSS на клетку. */
  scale: number;
}

/** Размер холста в пикселях CSS. */
export interface Viewport {
  width: number;
  height: number;
}

/** Точка мира под точкой холста. x не приведён к карте. */
export function toWorld(camera: Camera, viewport: Viewport, screenX: number, screenY: number) {
  return {
    x: camera.x + (screenX - viewport.width / 2) / camera.scale,
    y: camera.y + (screenY - viewport.height / 2) / camera.scale,
  };
}

/** Клетка под точкой холста или null выше и ниже карты. */
export function cellAt(
  camera: Camera,
  viewport: Viewport,
  world: { width: number; height: number },
  screenX: number,
  screenY: number,
): { x: number; y: number } | null {
  const point = toWorld(camera, viewport, screenX, screenY);
  const y = Math.floor(point.y);
  if (y < 0 || y >= world.height) return null;
  const x = ((Math.floor(point.x) % world.width) + world.width) % world.width;
  return { x, y };
}
