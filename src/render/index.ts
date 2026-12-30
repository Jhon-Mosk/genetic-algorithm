/** Всё, что отрисовка показывает интерфейсу. Другие файлы отрисовки снаружи не импортировать. */
export * from '#/src/render/camera.ts';
export type * from '#/src/render/renderer.ts';
export { createRenderer } from '#/src/render/webgl.ts';
