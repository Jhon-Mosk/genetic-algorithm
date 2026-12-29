import type { Rules } from '#/src/engine/config.ts';
import type { Random } from '#/src/engine/random.ts';
import { HEALTH } from '#/src/engine/snapshot.ts';
import { DIRECTIONS, REMAINS, type State, WALL } from '#/src/engine/state.ts';

/** Квадрат расстояния между клетками, по горизонтали поле замкнуто. */
export function squaredDistance(width: number, x1: number, y1: number, x2: number, y2: number) {
  const direct = Math.abs(x1 - x2);
  const dx = Math.min(direct, width - direct);
  const dy = y1 - y2;
  return dx * dx + dy * dy;
}

export function strikeMeteorite(state: State, rules: Rules, x: number, y: number, radius: number) {
  const { width, grid } = state;
  // Обе стороны сравнения умножены на 100 в квадрате, чтобы не делить
  const core = radius * (100 - rules.meteoriteRim);
  for (let cell = 0; cell < state.cells; cell++) {
    const column = state.columnOf[cell];
    const distance = squaredDistance(width, column, (cell - column) / width, x, y);
    if (distance > radius * radius) continue;
    const content = grid[cell];
    const inRim = distance * 100 * 100 >= core * core;
    if (content > 0) {
      if (inRim) state.killBot(content - 1);
      else state.removeBot(content - 1);
    } else if (content === REMAINS && !inRim) state.removeRemains(cell);
  }
}

/** Заражает первых ботов. false: заболеть некому. */
export function startEpidemic(state: State, rules: Rules, random: Random): boolean {
  let infected = 0;
  while (infected < rules.epidemicStart && infectInLargestFamily(state, rules, random)) infected++;
  return infected > 0;
}

/** Заражает случайного здорового в самой большой семье, где такие есть. false: таких нет. */
function infectInLargestFamily(state: State, rules: Rules, random: Random): boolean {
  const { family, familySize, familyId, health, queueLength } = state;
  const healthy = new Int32Array(state.cells);
  let chosen = -1;
  for (let i = 0; i < queueLength; i++) {
    const slot = state.queued(i);
    if (slot < 0 || health[slot] !== HEALTH.healthy) continue;
    const candidate = family[slot];
    healthy[candidate]++;
    const larger = chosen < 0 ? 1 : familySize[candidate] - familySize[chosen];
    if (larger > 0 || (larger === 0 && familyId[candidate] < familyId[chosen])) chosen = candidate;
  }
  if (chosen < 0) return false;

  let skip = random.below(healthy[chosen]);
  for (let i = 0; i < queueLength; i++) {
    const slot = state.queued(i);
    if (slot < 0 || health[slot] !== HEALTH.healthy || family[slot] !== chosen) continue;
    if (skip-- === 0) {
      state.infect(slot, rules.sickTurns);
      break;
    }
  }
  return true;
}

/** Шаг болезни в ходе мира. Очередь должна быть без погибших. */
export function spreadDisease(state: State, rules: Rules, random: Random) {
  if (state.sickCount === 0) return;
  const { health, sickLeft } = state;
  // Кто заразится на этом шаге, сам начнёт заражать со следующего
  const sick = new Int32Array(state.sickCount);
  let count = 0;
  for (let i = 0; i < state.queueLength; i++) {
    const slot = state.queueSlot[i];
    if (health[slot] === HEALTH.sick) sick[count++] = slot;
  }

  for (const slot of sick) {
    for (let direction = 0; direction < DIRECTIONS; direction++) {
      const cell = state.neighbor(state.cell[slot], direction);
      if (cell === WALL || state.grid[cell] <= 0) continue;
      const other = state.grid[cell] - 1;
      if (health[other] !== HEALTH.healthy) continue;
      if (state.distanceBetween(slot, other) > rules.infectionDistance) continue;
      if (random.chance(rules.infectionChance)) state.infect(other, rules.sickTurns);
    }
    if (--sickLeft[slot] === 0) state.recover(slot);
  }
}
