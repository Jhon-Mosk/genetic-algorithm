import { Random, STREAM } from '#/src/engine/random.ts';

/** Примерный поперечник материка или моря, клеток. */
const FEATURE_SIZE = 80;
/** Мельче этого подробности не рисуем: получится россыпь точек. */
const MIN_FEATURE_SIZE = 8;

const DIAGONAL = 0.707_106_781_186_547_5;
const GRADIENT_X = [1, DIAGONAL, 0, -DIAGONAL, -1, -DIAGONAL, 0, DIAGONAL];
const GRADIENT_Y = [0, DIAGONAL, 1, DIAGONAL, 0, -DIAGONAL, -1, -DIAGONAL];

const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const mix = (from: number, to: number, t: number) => from + (to - from) * t;

/** Прибавляет к карте один слой шума Перлина с `columns` ячейками по горизонтали, без шва. */
function addNoise(
  map: Float64Array,
  width: number,
  height: number,
  columns: number,
  weight: number,
  random: Random,
) {
  const size = width / columns;
  const rows = Math.ceil(height / size) + 1;
  const gradients = new Uint8Array(columns * rows);
  for (let i = 0; i < gradients.length; i++) gradients[i] = random.below(GRADIENT_X.length);

  const corner = (column: number, row: number, dx: number, dy: number) => {
    const gradient = gradients[row * columns + (column % columns)];
    return GRADIENT_X[gradient] * dx + GRADIENT_Y[gradient] * dy;
  };

  for (let y = 0; y < height; y++) {
    const row = Math.floor(y / size);
    const dy = y / size - row;
    for (let x = 0; x < width; x++) {
      const column = Math.floor(x / size);
      const dx = x / size - column;
      const top = mix(corner(column, row, dx, dy), corner(column + 1, row, dx - 1, dy), smooth(dx));
      const bottom = mix(
        corner(column, row + 1, dx, dy - 1),
        corner(column + 1, row + 1, dx - 1, dy - 1),
        smooth(dx),
      );
      map[y * width + x] += mix(top, bottom, smooth(dy)) * weight;
    }
  }
}

/** Высоты клеток 0–255: сглаженный шум, растянутый на весь диапазон. */
export function createElevation(
  seed: number,
  width: number,
  height: number,
): Uint8Array<ArrayBuffer> {
  const random = new Random(seed, STREAM.terrain);
  const map = new Float64Array(width * height);
  let columns = Math.max(3, Math.round(width / FEATURE_SIZE));
  let weight = 1;
  do {
    addNoise(map, width, height, columns, weight, random);
    columns *= 2;
    weight /= 2;
  } while (width / columns >= MIN_FEATURE_SIZE);

  let min = map[0];
  let max = map[0];
  for (const value of map) {
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  const scale = max > min ? 255 / (max - min) : 0;
  return Uint8Array.from(map, (value) => Math.round((value - min) * scale));
}
