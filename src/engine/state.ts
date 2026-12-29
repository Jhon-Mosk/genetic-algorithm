import { GENOME_LENGTH } from '#/src/engine/commands.ts';
import type { WorldConfig } from '#/src/engine/config.ts';
import type { Random } from '#/src/engine/random.ts';
import {
  COLOR_CHANNELS,
  DIET_CHANNELS,
  DIRECTION_DX,
  DIRECTION_DY,
  HEALTH,
} from '#/src/engine/snapshot.ts';

/** Значения State.grid. Больше 0: место бота + 1. */
export const EMPTY = 0;
export const REMAINS = -1;
/** Вместо клетки: за верхним или нижним краем поля. */
export const WALL = -1;

export const DIRECTIONS = DIRECTION_DX.length;

/** Сколько генов отличается у двух геномов, лежащих в массивах с указанных позиций. */
function genomeDistance(a: Uint8Array, aStart: number, b: Uint8Array, bStart: number): number {
  let distance = 0;
  for (let i = 0; i < GENOME_LENGTH; i++) {
    if (a[aStart + i] !== b[bStart + i]) distance++;
  }
  return distance;
}

/** Стопка свободных мест в массивах: места умерших занимают новые. */
class FreePlaces {
  private readonly places: Int32Array;
  private count: number;

  constructor(capacity: number) {
    this.places = Int32Array.from({ length: capacity }, (_, i) => capacity - 1 - i);
    this.count = capacity;
  }

  take() {
    return this.places[--this.count];
  }

  release(place: number) {
    this.places[this.count++] = place;
  }
}

/**
 * Клетки, боты и семьи. Бот и семья занимают место (slot) в параллельных массивах, номера (id)
 * только растут. Здесь лишь хранение: правила в turn.ts и disasters.ts.
 */
export class State {
  readonly width: number;
  readonly cells: number;
  readonly remainsStart: number;

  readonly grid: Int32Array;
  readonly remainsEnergy: Float64Array;
  readonly columnOf: Uint16Array;

  // Боты. id равен 0 у свободного места. Энергия в Float64: в пределах правил не переполнится
  readonly id: Float64Array;
  readonly cell: Int32Array;
  readonly energy: Float64Array;
  readonly minerals: Float64Array;
  readonly age: Uint32Array;
  readonly direction: Uint8Array;
  readonly pointer: Uint8Array;
  readonly health: Uint8Array;
  readonly sickLeft: Float64Array;
  readonly diet: Float64Array;
  readonly genome: Uint8Array;
  readonly family: Int32Array;

  // Семьи
  readonly familyId: Float64Array;
  readonly familySize: Int32Array;
  readonly familyColor: Uint8Array;
  readonly founderGenome: Uint8Array;

  /**
   * Очередь ходов: место и номер, номера по возрастанию. У погибшего номер в очереди не совпадает
   * с id места: место свободно или занято другим.
   */
  readonly queueSlot: Int32Array;
  readonly queueId: Float64Array;
  queueLength = 0;

  population = 0;
  remainsCount = 0;
  familyCount = 0;
  sickCount = 0;

  private lastBotId = 0;
  private lastFamilyId = 0;
  private readonly freeSlots: FreePlaces;
  private readonly freeFamilies: FreePlaces;

  constructor({ width, height, rules }: WorldConfig) {
    const cells = width * height;
    this.width = width;
    this.cells = cells;
    this.remainsStart = rules.remainsEnergy;
    this.grid = new Int32Array(cells);
    this.remainsEnergy = new Float64Array(cells);
    this.columnOf = Uint16Array.from({ length: cells }, (_, cell) => cell % width);

    this.id = new Float64Array(cells);
    this.cell = new Int32Array(cells);
    this.energy = new Float64Array(cells);
    this.minerals = new Float64Array(cells);
    this.age = new Uint32Array(cells);
    this.direction = new Uint8Array(cells);
    this.pointer = new Uint8Array(cells);
    this.health = new Uint8Array(cells);
    this.sickLeft = new Float64Array(cells);
    this.diet = new Float64Array(cells * DIET_CHANNELS);
    this.genome = new Uint8Array(cells * GENOME_LENGTH);
    this.family = new Int32Array(cells);
    this.freeSlots = new FreePlaces(cells);

    this.familyId = new Float64Array(cells);
    this.familySize = new Int32Array(cells);
    this.familyColor = new Uint8Array(cells * COLOR_CHANNELS);
    this.founderGenome = new Uint8Array(cells * GENOME_LENGTH);
    this.freeFamilies = new FreePlaces(cells);

    // За ход бот делится не больше двух раз: командой и от избытка энергии
    this.queueSlot = new Int32Array(cells * 3);
    this.queueId = new Float64Array(cells * 3);
  }

  /** Соседняя клетка или WALL. По горизонтали поле замкнуто. */
  neighbor(cell: number, direction: number): number {
    const dx = DIRECTION_DX[direction];
    const target = cell + DIRECTION_DY[direction] * this.width;
    if (target < 0 || target >= this.cells) return WALL;
    if (dx === 0) return target;
    const x = this.columnOf[cell] + dx;
    if (x < 0) return target + dx + this.width;
    return x === this.width ? target + dx - this.width : target + dx;
  }

  /** Первая пустая клетка вокруг, начиная с направления, по часовой стрелке. Или WALL. */
  emptyNeighbor(cell: number, direction: number): number {
    for (let i = 0; i < DIRECTIONS; i++) {
      const target = this.neighbor(cell, (direction + i) % DIRECTIONS);
      if (target !== WALL && this.grid[target] === EMPTY) return target;
    }
    return WALL;
  }

  /**
   * Новый здоровый бот в пустой клетке, последний в очереди. Геном и семью заполняет вызывающий:
   * сразу после геномов нужен joinFamily или foundFamily.
   */
  addBot(cell: number, direction: number, energy: number, minerals: number): number {
    const slot = this.freeSlots.take();
    const id = ++this.lastBotId;
    this.id[slot] = id;
    this.cell[slot] = cell;
    this.energy[slot] = energy;
    this.minerals[slot] = minerals;
    this.age[slot] = 0;
    this.direction[slot] = direction;
    this.pointer[slot] = 0;
    this.health[slot] = HEALTH.healthy;
    this.sickLeft[slot] = 0;
    this.diet.fill(0, slot * DIET_CHANNELS, (slot + 1) * DIET_CHANNELS);
    this.grid[cell] = slot + 1;
    this.queueSlot[this.queueLength] = slot;
    this.queueId[this.queueLength++] = id;
    this.population++;
    return slot;
  }

  /** Убирает бота, клетка пустеет. */
  removeBot(slot: number) {
    this.grid[this.cell[slot]] = EMPTY;
    this.id[slot] = 0;
    if (this.health[slot] === HEALTH.sick) this.sickCount--;
    this.population--;
    this.freeSlots.release(slot);
    const family = this.family[slot];
    if (--this.familySize[family] === 0) {
      this.familyCount--;
      this.freeFamilies.release(family);
    }
  }

  /** Бот умирает, на его месте останки. */
  killBot(slot: number) {
    this.removeBot(slot);
    this.addRemains(this.cell[slot], this.remainsStart);
  }

  addRemains(cell: number, energy: number) {
    this.grid[cell] = REMAINS;
    this.remainsEnergy[cell] = energy;
    this.remainsCount++;
  }

  removeRemains(cell: number) {
    this.grid[cell] = EMPTY;
    this.remainsCount--;
  }

  joinFamily(slot: number, family: number) {
    this.family[slot] = family;
    this.familySize[family]++;
  }

  /** Бот становится основателем новой семьи со своим нынешним геномом. */
  foundFamily(slot: number, red: number, green: number, blue: number): number {
    const family = this.freeFamilies.take();
    this.familyId[family] = ++this.lastFamilyId;
    this.familySize[family] = 0;
    this.familyCount++;
    const color = family * COLOR_CHANNELS;
    this.familyColor[color] = red;
    this.familyColor[color + 1] = green;
    this.familyColor[color + 2] = blue;
    this.familyColor[color + 3] = 255;
    const from = slot * GENOME_LENGTH;
    const to = family * GENOME_LENGTH;
    for (let i = 0; i < GENOME_LENGTH; i++) this.founderGenome[to + i] = this.genome[from + i];
    this.joinFamily(slot, family);
    return family;
  }

  distanceToFounder(slot: number, family: number): number {
    return genomeDistance(
      this.genome,
      slot * GENOME_LENGTH,
      this.founderGenome,
      family * GENOME_LENGTH,
    );
  }

  distanceBetween(a: number, b: number): number {
    return genomeDistance(this.genome, a * GENOME_LENGTH, this.genome, b * GENOME_LENGTH);
  }

  /** Случайный ген получает случайное значение. */
  mutate(slot: number, random: Random) {
    const position = random.below(GENOME_LENGTH);
    this.genome[slot * GENOME_LENGTH + position] = random.below(GENOME_LENGTH);
  }

  infect(slot: number, turns: number) {
    this.sickLeft[slot] = turns;
    if (turns === 0) {
      this.health[slot] = HEALTH.immune;
      return;
    }
    this.health[slot] = HEALTH.sick;
    this.sickCount++;
  }

  recover(slot: number) {
    this.health[slot] = HEALTH.immune;
    this.sickCount--;
  }

  /** Место бота, который стоит в очереди под этим индексом, или -1, если он уже погиб. */
  queued(index: number): number {
    const slot = this.queueSlot[index];
    return this.id[slot] === this.queueId[index] ? slot : -1;
  }

  /** Убирает из очереди погибших. */
  compactQueue() {
    let length = 0;
    for (let i = 0; i < this.queueLength; i++) {
      const slot = this.queued(i);
      if (slot < 0) continue;
      this.queueSlot[length] = slot;
      this.queueId[length++] = this.queueId[i];
    }
    this.queueLength = length;
  }

  /** Место бота по номеру или -1. Номера в очереди идут по возрастанию: двоичный поиск. */
  findBot(id: number): number {
    let from = 0;
    let to = this.queueLength - 1;
    while (from <= to) {
      const middle = (from + to) >> 1;
      const found = this.queueId[middle];
      if (found === id) return this.queued(middle);
      if (found < id) from = middle + 1;
      else to = middle - 1;
    }
    return -1;
  }
}
