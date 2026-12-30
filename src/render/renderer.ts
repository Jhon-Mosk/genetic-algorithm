import type { Snapshot, Terrain } from '#/src/engine/index.ts';
import type { Camera } from '#/src/render/camera.ts';

/** По чему раскрашены боты. */
export type ColorMode = 'diet' | 'family' | 'energy' | 'age';

/** Круг на карте в клетках: прицел или удар метеорита. */
export interface Circle {
  x: number;
  y: number;
  radius: number;
}

/** Что и как показать в кадре. */
export interface View {
  camera: Camera;
  mode: ColorMode;
  /** Затемнять ночную сторону. */
  night: boolean;
  /** Прицел метеорита под курсором, null: не показывать. */
  target: Circle | null;
}

/** Строка подписи к раскраске. Для плавной шкалы: несколько опорных цветов по порядку. */
export interface LegendItem {
  label: string;
  /** Цвет CSS. */
  color: string;
}

/**
 * Отрисовка мира. Её подменяют на этапе 4, поэтому интерфейс знает только этот файл и camera.ts.
 * Жесты, камера и панели живут в src/ui, здесь только картинка.
 */
export interface Renderer {
  /** Подписи к раскраскам. Цвета выбирает отрисовка, показывает интерфейс. */
  readonly legend: Readonly<Record<ColorMode, readonly LegendItem[]>>;

  /**
   * Новое состояние мира. Всё нужное скопировать до возврата: потом буфер снимка уходит обратно
   * в фоновый поток и читать его нельзя. Снимок не менять.
   */
  update(snapshot: Snapshot): void;

  /** Рисует кадр. Вызывается на каждый кадр экрана, в том числе на паузе. now в миллисекундах. */
  draw(view: View, now: number): void;

  /** Метеорит упал: повод для вспышки. Мир изменится в следующем снимке. */
  strike(circle: Circle): void;

  /** Размер холста в пикселях CSS и число физических пикселей на один. */
  resize(width: number, height: number, pixelRatio: number): void;

  /** Освобождает видеопамять. После вызова отрисовкой не пользуются. */
  dispose(): void;
}

/** Создаёт отрисовку для одного мира. Нет WebGL2: ошибка Error с текстом для человека. */
export type CreateRenderer = (canvas: HTMLCanvasElement, terrain: Terrain) => Renderer;
