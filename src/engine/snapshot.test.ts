import { describe, expect, it } from 'vitest';
import { COLOR_CHANNELS, createSnapshot, DIET_CHANNELS } from '#/src/engine/index.ts';

const arraysOf = (snapshot: object) =>
  Object.values(snapshot).filter((value) => ArrayBuffer.isView(value));

describe('снимок мира', () => {
  it('массивы покрывают весь буфер и не пересекаются', () => {
    const snapshot = createSnapshot(17, 19);
    const ranges = arraysOf(snapshot)
      .map((array) => [array.byteOffset, array.byteOffset + array.byteLength])
      .sort((a, b) => a[0] - b[0]);

    expect(ranges).toHaveLength(11);
    let end = 0;
    for (const [from, to] of ranges) {
      expect(from).toBe(end);
      end = to;
    }
    expect(end).toBe(snapshot.buffer.byteLength);
  });

  it('на клетку одно значение, у питания и цвета семьи четыре, солнце по столбцам', () => {
    const { botId, cell, diet, familyColor, daylight } = createSnapshot(17, 19);
    expect(botId).toHaveLength(17 * 19);
    expect(cell).toHaveLength(17 * 19);
    expect(diet).toHaveLength(17 * 19 * DIET_CHANNELS);
    expect(familyColor).toHaveLength(17 * 19 * COLOR_CHANNELS);
    expect(daylight).toHaveLength(17);
  });

  it('передаётся в другой поток без копирования и сохраняет данные', () => {
    const sent = createSnapshot(17, 19);
    sent.tick = 7;
    sent.botId[5] = 123_456;
    sent.diet[3] = 200;

    const received = structuredClone(sent, { transfer: [sent.buffer] });

    expect(sent.buffer.byteLength).toBe(0);
    expect(received.tick).toBe(7);
    expect(received.botId[5]).toBe(123_456);
    expect(received.diet[3]).toBe(200);
    for (const array of arraysOf(received)) expect(array.buffer).toBe(received.buffer);
  });
});
