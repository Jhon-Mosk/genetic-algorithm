/**
 * Отмечает клетки самого большого участка из подходящих клеток. Клетки одного участка соседи,
 * в том числе по диагонали, карта замкнута по горизонтали. Несколько наибольших: отмечены все.
 */
export function largestAreas(
  width: number,
  height: number,
  fits: (cell: number) => boolean,
): Uint8Array {
  const cells = width * height;
  /** Номер участка по клетке, 0: ещё не обошли или не подходит. */
  const areaOf = new Int32Array(cells);
  const sizes = [0];
  const queue = new Int32Array(cells);
  let largest = 0;
  for (let start = 0; start < cells; start++) {
    if (areaOf[start] !== 0 || !fits(start)) continue;
    const area = sizes.length;
    areaOf[start] = area;
    queue[0] = start;
    let size = 1;
    for (let i = 0; i < size; i++) {
      const x = queue[i] % width;
      const y = (queue[i] - x) / width;
      for (let dy = -1; dy <= 1; dy++) {
        if (y + dy < 0 || y + dy >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const next = (y + dy) * width + ((x + dx + width) % width);
          if (areaOf[next] !== 0 || !fits(next)) continue;
          areaOf[next] = area;
          queue[size++] = next;
        }
      }
    }
    sizes.push(size);
    largest = Math.max(largest, size);
  }
  return Uint8Array.from(areaOf, (area) => (area !== 0 && sizes[area] === largest ? 1 : 0));
}
