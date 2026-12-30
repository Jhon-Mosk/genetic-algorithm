import { largestAreas } from '#/src/engine/areas.ts';
import { COMMANDS, GENOME_LENGTH } from '#/src/engine/commands.ts';
import type { LiveSettings, WorldConfig } from '#/src/engine/config.ts';
import {
  spreadDisease,
  squaredDistance,
  startEpidemic,
  strikeMeteorite,
} from '#/src/engine/disasters.ts';
import type {
  BotDetails,
  CreateEngine,
  Engine,
  Intervention,
  JournalEntry,
} from '#/src/engine/engine.ts';
import { Environment } from '#/src/engine/environment.ts';
import { Random, STREAM } from '#/src/engine/random.ts';
import {
  CELL,
  COLOR_CHANNELS,
  DIET_CHANNELS,
  type Snapshot,
  type Terrain,
  type WorldStats,
} from '#/src/engine/snapshot.ts';
import { EMPTY, REMAINS, State } from '#/src/engine/state.ts';
import { createElevation } from '#/src/engine/terrain.ts';
import { BotTurns } from '#/src/engine/turn.ts';
import { checkConfig, checkIntervention } from '#/src/engine/validation.ts';

const MAX_UINT16 = 0xffff;
const FIRST_FAMILY_COLOR = 128;

/** Каким поставить бота. Чего нет, то как у первого бота мира. */
export interface BotSetup {
  x: number;
  y: number;
  direction?: number;
  energy?: number;
  minerals?: number;
  /** Начало генома, остальные гены: photosynthesize. */
  genome?: ArrayLike<number>;
  /** Номер живого бота, в чью семью записать. Без него: новая семья. */
  relativeOf?: number;
}

/** Движок. Наружу виден только как Engine: методы расстановки нужны тестам. */
export class World implements Engine {
  readonly config: Readonly<WorldConfig>;
  readonly terrain: Terrain;
  /** При записи заменяется новым замороженным массивом: отданный наружу изменить нельзя. */
  journal: readonly JournalEntry[] = Object.freeze([]);
  tick = 0;

  private readonly live: LiveSettings;
  private readonly state: State;
  private readonly environment: Environment;
  private readonly random: Random;
  private readonly turns: BotTurns;

  /** `elevation` заменяет рельеф из seed. */
  constructor(config: WorldConfig, elevation?: Uint8Array) {
    this.config = checkConfig(config);
    const { seed, width, height, live } = this.config;
    const heights = elevation ?? createElevation(seed, width, height);
    // Наружу копия: получатель может передать её буфер в другой поток
    this.terrain = { width, height, elevation: Uint8Array.from(heights) };
    this.live = { ...live };
    this.random = new Random(seed, STREAM.history);
    this.state = new State(this.config);
    this.environment = new Environment(this.config, heights);
    this.environment.applySettings(this.live);
    this.environment.setTick(0);
    this.turns = new BotTurns(this.state, this.environment, this.random, this.config, this.live);
    this.seedLife();
  }

  step() {
    const { state } = this;
    // Новорождённые встают в конец очереди и в этом ходе не участвуют
    const length = state.queueLength;
    for (let i = 0; i < length; i++) {
      const slot = state.queued(i);
      if (slot >= 0) this.turns.run(slot);
    }
    state.compactQueue();
    this.decayRemains();
    spreadDisease(state, this.config.rules, this.random);
    this.tick++;
    this.environment.setTick(this.tick);
  }

  apply(action: Intervention): boolean {
    const checked = checkIntervention(action, this.config);
    if (!this.perform(checked)) return false;
    const entry = Object.freeze({ tick: this.tick, action: checked });
    this.journal = Object.freeze([...this.journal, entry]);
    return true;
  }

  writeSnapshot(target: Snapshot) {
    const { state } = this;
    const { width, height } = this.config;
    if (target.width !== width || target.height !== height) {
      throw new RangeError(
        `Снимок ${target.width}×${target.height} не подходит миру ${width}×${height}`,
      );
    }
    new Uint8Array(target.buffer).fill(0);
    target.tick = this.tick;
    target.seaLevel = this.live.seaLevel;
    target.daylight.set(this.environment.sun);

    const byDiet: WorldStats['byDiet'] = [0, 0, 0, 0];
    for (let cell = 0; cell < state.cells; cell++) {
      const content = state.grid[cell];
      if (content === EMPTY) continue;
      if (content === REMAINS) {
        target.cell[cell] = CELL.remains;
        target.energy[cell] = Math.min(MAX_UINT16, state.remainsEnergy[cell]);
        continue;
      }
      const slot = content - 1;
      const family = state.family[slot];
      target.cell[cell] = CELL.bot;
      target.botId[cell] = state.id[slot];
      target.family[cell] = state.familyId[family];
      target.age[cell] = state.age[slot];
      target.energy[cell] = Math.min(MAX_UINT16, state.energy[slot]);
      target.minerals[cell] = Math.min(MAX_UINT16, state.minerals[slot]);
      target.direction[cell] = state.direction[slot];
      target.health[cell] = state.health[slot];
      this.writeDiet(slot, target.diet, cell * DIET_CHANNELS);
      for (let i = 0; i < COLOR_CHANNELS; i++) {
        target.familyColor[cell * COLOR_CHANNELS + i] =
          state.familyColor[family * COLOR_CHANNELS + i];
      }
      this.countDiet(slot, byDiet);
    }
    target.stats = this.statsWith(byDiet);
  }

  stats(): WorldStats {
    const byDiet: WorldStats['byDiet'] = [0, 0, 0, 0];
    for (let i = 0; i < this.state.queueLength; i++) {
      const slot = this.state.queued(i);
      if (slot >= 0) this.countDiet(slot, byDiet);
    }
    return this.statsWith(byDiet);
  }

  inspect(botId: number): BotDetails | null {
    const { state } = this;
    const slot = state.findBot(botId);
    if (slot < 0) return null;
    const cell = state.cell[slot];
    const x = state.columnOf[cell];
    const diet: BotDetails['diet'] = [0, 0, 0, 0];
    this.writeDiet(slot, diet, 0);
    return {
      id: botId,
      x,
      y: (cell - x) / state.width,
      direction: state.direction[slot],
      energy: state.energy[slot],
      minerals: state.minerals[slot],
      age: state.age[slot],
      family: state.familyId[state.family[slot]],
      health: state.health[slot],
      diet,
      genome: Uint8Array.from(this.genomeOf(slot)),
      pointer: state.pointer[slot],
    };
  }

  /** Для тестов: ставит бота в пустую клетку, возвращает его номер. */
  placeBot(setup: BotSetup): number {
    const { state } = this;
    const cell = setup.y * state.width + setup.x;
    if (state.grid[cell] !== EMPTY) throw new Error(`Клетка ${setup.x}, ${setup.y} занята`);
    const { direction = 0, energy = this.config.rules.startEnergy, minerals = 0 } = setup;
    const slot = state.addBot(cell, direction, energy, minerals);
    const genome = this.genomeOf(slot);
    genome.fill(COMMANDS.photosynthesize);
    if (setup.genome) genome.set(setup.genome);
    if (setup.relativeOf === undefined) {
      state.foundFamily(slot, FIRST_FAMILY_COLOR, FIRST_FAMILY_COLOR, FIRST_FAMILY_COLOR);
    } else {
      state.joinFamily(slot, state.family[state.findBot(setup.relativeOf)]);
    }
    return state.id[slot];
  }

  /** Для тестов: кладёт останки в пустую клетку. */
  placeRemains(x: number, y: number, energy: number) {
    this.state.addRemains(y * this.state.width + x, energy);
  }

  /** Для тестов: убирает всех ботов и останки. */
  clear() {
    const { state } = this;
    for (let cell = 0; cell < state.cells; cell++) {
      if (state.grid[cell] > 0) state.removeBot(state.grid[cell] - 1);
      else if (state.grid[cell] === REMAINS) state.removeRemains(cell);
    }
    state.compactQueue();
  }

  private perform(action: Intervention): boolean {
    const { state, random } = this;
    const { rules } = this.config;
    switch (action.type) {
      case 'settings':
        if (Object.keys(action.changes).length === 0) return false;
        Object.assign(this.live, action.changes);
        this.environment.applySettings(this.live);
        return true;
      case 'meteorite':
        strikeMeteorite(state, rules, action.x, action.y, action.radius);
        return true;
      case 'epidemic':
        return startEpidemic(state, rules, random);
      case 'reseed':
        if (state.population > 0) return false;
        this.seedLife();
        return true;
    }
  }

  /** Первый бот мира, он же при повторном заселении. */
  private seedLife() {
    const { state } = this;
    state.compactQueue();
    const cell = this.findSeedCell();
    if (state.grid[cell] === REMAINS) state.removeRemains(cell);
    const x = state.columnOf[cell];
    this.placeBot({ x, y: (cell - x) / state.width });
  }

  private findSeedCell(): number {
    const { state, environment } = this;
    const { width, height } = this.config;
    const centerX = Math.floor(width / 2);
    const centerY = Math.floor(height / 2);
    // На крошечном острове потомкам нет места, и жизнь гаснет в самом начале
    const spacious = largestAreas(width, height, (cell) => environment.noonLight(cell) > 0);
    let best = centerY * width + centerX;
    let bestLight = 0;
    let bestDistance = 0;
    for (let cell = 0; cell < state.cells; cell++) {
      if (spacious[cell] === 0) continue;
      const light = environment.noonLight(cell);
      if (light < bestLight) continue;
      const x = state.columnOf[cell];
      const distance = squaredDistance(width, x, (cell - x) / width, centerX, centerY);
      if (light > bestLight || distance < bestDistance) {
        best = cell;
        bestLight = light;
        bestDistance = distance;
      }
    }
    return best;
  }

  private decayRemains() {
    const { state } = this;
    if (state.remainsCount === 0) return;
    const { grid, remainsEnergy } = state;
    const { remainsDecay } = this.config.rules;
    for (let cell = 0; cell < state.cells; cell++) {
      if (grid[cell] !== REMAINS) continue;
      remainsEnergy[cell] -= remainsDecay;
      if (remainsEnergy[cell] <= 0) state.removeRemains(cell);
    }
  }

  private genomeOf(slot: number): Uint8Array {
    return this.state.genome.subarray(slot * GENOME_LENGTH, (slot + 1) * GENOME_LENGTH);
  }

  private statsWith(byDiet: WorldStats['byDiet']): WorldStats {
    const { population, remainsCount, familyCount, sickCount } = this.state;
    return {
      population,
      remains: remainsCount,
      families: familyCount,
      sick: sickCount,
      byDiet,
    };
  }

  /** Записывает доли питания 0–255. Кто ничего не ел: нули. */
  private writeDiet(slot: number, target: Uint8Array | number[], offset: number) {
    const { diet } = this.state;
    const start = slot * DIET_CHANNELS;
    let total = 0;
    for (let i = 0; i < DIET_CHANNELS; i++) total += diet[start + i];
    if (total === 0) return;
    for (let i = 0; i < DIET_CHANNELS; i++) {
      target[offset + i] = Math.floor((diet[start + i] * 255) / total);
    }
  }

  private countDiet(slot: number, byDiet: WorldStats['byDiet']) {
    const { diet } = this.state;
    const start = slot * DIET_CHANNELS;
    let main = 0;
    for (let i = 1; i < DIET_CHANNELS; i++) {
      if (diet[start + i] > diet[start + main]) main = i;
    }
    if (diet[start + main] > 0) byDiet[main]++;
  }
}

export const createEngine: CreateEngine = (config) => new World(config);
