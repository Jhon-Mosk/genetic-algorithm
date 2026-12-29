import {
  COMMANDS,
  type CommandName,
  GENOME_LENGTH,
  TURN_ENDING_COMMANDS,
} from '#/src/engine/commands.ts';
import type { LiveSettings, WorldConfig } from '#/src/engine/config.ts';
import type { Environment } from '#/src/engine/environment.ts';
import type { Random } from '#/src/engine/random.ts';
import { COLOR_CHANNELS, DIET, DIET_CHANNELS, HEALTH } from '#/src/engine/snapshot.ts';
import { DIRECTIONS, EMPTY, REMAINS, type State, WALL } from '#/src/engine/state.ts';

/** Код цели: на столько генов от команды лежит величина перехода. */
const TARGET = { empty: 2, wall: 3, remains: 4, stranger: 5, relative: 6 } as const;
/** Коды перехода у проверок. */
const LESS = 2;
const NOT_LESS = 3;
const SURROUNDED = 1;
const HAS_SPACE = 2;

/** Гены сравнивают высоту с полным диапазоном 0–255, энергию и минералы с тысячей. */
const ELEVATION_SCALE = 256;
const RESOURCE_SCALE = 1000;

const ENDS_TURN = new Uint8Array(GENOME_LENGTH);
const IS_COMMAND = new Uint8Array(GENOME_LENGTH);
for (const [name, code] of Object.entries(COMMANDS)) {
  IS_COMMAND[code] = 1;
  if (TURN_ENDING_COMMANDS.has(name as CommandName)) ENDS_TURN[code] = 1;
}

/** Ходы ботов по правилам из docs/RULES.md. Кто должен умереть, получает энергию ≤ 0. */
export class BotTurns {
  private readonly state: State;
  private readonly environment: Environment;
  private readonly random: Random;
  private readonly config: WorldConfig;
  private readonly live: Readonly<LiveSettings>;

  /** `live` меняется снаружи, здесь только читается. */
  constructor(
    state: State,
    environment: Environment,
    random: Random,
    config: WorldConfig,
    live: Readonly<LiveSettings>,
  ) {
    this.state = state;
    this.environment = environment;
    this.random = random;
    this.config = config;
    this.live = live;
  }

  run(slot: number) {
    const { state } = this;
    const { energy, minerals } = state;
    const { rules, turnCost } = this.config;

    for (let i = 0; i < rules.commandsPerTurn && energy[slot] > 0; i++) {
      const code = state.genome[slot * GENOME_LENGTH + state.pointer[slot]];
      if (IS_COMMAND[code] === 0) {
        state.pointer[slot] = (state.pointer[slot] + code) % GENOME_LENGTH;
        continue;
      }
      this.execute(slot, code);
      if (ENDS_TURN[code] === 1) break;
    }

    if (energy[slot] > rules.divideThreshold) this.divide(slot);
    if (energy[slot] > 0) {
      energy[slot] -= turnCost + (state.health[slot] === HEALTH.sick ? rules.sickCost : 0);
      state.age[slot]++;
      minerals[slot] = Math.min(
        rules.maxMinerals,
        minerals[slot] + this.environment.minerals(state.cell[slot]),
      );
    }
    if (energy[slot] <= 0) state.killBot(slot);
  }

  private execute(slot: number, code: number) {
    const { state, environment } = this;
    const { rules } = this.config;
    switch (code) {
      case COMMANDS.turn:
        state.direction[slot] = (state.direction[slot] + this.gene(slot, 1)) % DIRECTIONS;
        this.advance(slot, 2);
        break;
      case COMMANDS.photosynthesize: {
        const cell = state.cell[slot];
        this.feed(slot, DIET.light, environment.light(cell, state.columnOf[cell]));
        this.advance(slot, 1);
        break;
      }
      case COMMANDS.digestMinerals: {
        const portion = Math.min(rules.digestPortion, state.minerals[slot]);
        state.minerals[slot] -= portion;
        this.feed(slot, DIET.minerals, portion * rules.mineralEnergy);
        this.advance(slot, 1);
        break;
      }
      case COMMANDS.move:
      case COMMANDS.eat:
      case COMMANDS.look:
      case COMMANDS.share:
      case COMMANDS.give:
        this.executeOnTarget(slot, code);
        break;
      case COMMANDS.checkElevation:
        this.compare(slot, environment.elevation[state.cell[slot]], ELEVATION_SCALE);
        break;
      case COMMANDS.checkEnergy:
        this.compare(slot, state.energy[slot], RESOURCE_SCALE);
        break;
      case COMMANDS.checkMinerals:
        this.compare(slot, state.minerals[slot], RESOURCE_SCALE);
        break;
      case COMMANDS.checkSurroundings:
        this.jump(slot, state.emptyNeighbor(state.cell[slot], 0) === WALL ? SURROUNDED : HAS_SPACE);
        break;
      case COMMANDS.divide:
        this.advance(slot, 1);
        this.divide(slot);
        break;
      case COMMANDS.mutate:
        this.advance(slot, 1);
        state.mutate(slot, this.random);
        break;
      case COMMANDS.attackGenome:
        this.advance(slot, 1);
        this.attackGenome(slot);
        break;
    }
  }

  private executeOnTarget(slot: number, code: number) {
    const { state } = this;
    const direction = (state.direction[slot] + this.gene(slot, 1)) % DIRECTIONS;
    const cell = state.neighbor(state.cell[slot], direction);
    const content = cell === WALL ? EMPTY : state.grid[cell];
    const other = content - 1;

    let target: number = TARGET.empty;
    if (cell === WALL) target = TARGET.wall;
    else if (content === REMAINS) target = TARGET.remains;
    else if (content !== EMPTY) {
      target = state.family[other] === state.family[slot] ? TARGET.relative : TARGET.stranger;
    }
    this.jump(slot, target);

    if (code === COMMANDS.move) {
      if (target === TARGET.empty) {
        state.grid[state.cell[slot]] = EMPTY;
        state.grid[cell] = slot + 1;
        state.cell[slot] = cell;
      }
    } else if (code === COMMANDS.eat) {
      state.energy[slot] -= this.config.rules.eatCost;
      if (target === TARGET.remains) {
        this.feed(slot, DIET.remains, state.remainsEnergy[cell]);
        state.removeRemains(cell);
      } else if (content > 0) this.attack(slot, other);
    } else if (content > 0) {
      if (code === COMMANDS.share) this.share(slot, other);
      else if (code === COMMANDS.give) this.give(slot, other);
    }
  }

  private gene(slot: number, offset: number): number {
    const { genome, pointer } = this.state;
    return genome[slot * GENOME_LENGTH + ((pointer[slot] + offset) % GENOME_LENGTH)];
  }

  private advance(slot: number, step: number) {
    const { pointer } = this.state;
    pointer[slot] = (pointer[slot] + step) % GENOME_LENGTH;
  }

  /** «Переход по коду» из правил. */
  private jump(slot: number, code: number) {
    this.advance(slot, this.gene(slot, code));
  }

  private compare(slot: number, value: number, scale: number) {
    const threshold = Math.floor((scale * this.gene(slot, 1)) / GENOME_LENGTH);
    this.jump(slot, value < threshold ? LESS : NOT_LESS);
  }

  /** Бот получает энергию, источник попадает в историю питания. */
  private feed(slot: number, source: number, amount: number) {
    this.state.energy[slot] += amount;
    this.state.diet[slot * DIET_CHANNELS + source] += amount;
  }

  private share(slot: number, other: number) {
    const { energy, minerals } = this.state;
    const spareEnergy = energy[slot] - energy[other];
    const spareMinerals = minerals[slot] - minerals[other];
    if (spareEnergy > 0) this.transfer(energy, slot, other, Math.floor(spareEnergy / 2));
    if (spareMinerals > 0) this.transfer(minerals, slot, other, Math.floor(spareMinerals / 2));
  }

  private give(slot: number, other: number) {
    const { energy, minerals } = this.state;
    const { giveShare, maxMinerals } = this.config.rules;
    const percent = Math.min(giveShare, 100);
    this.transfer(energy, slot, other, Math.floor((energy[slot] * percent) / 100));
    const part = Math.floor((minerals[slot] * percent) / 100);
    this.transfer(minerals, slot, other, Math.min(part, maxMinerals - minerals[other]));
  }

  private transfer(resource: Float64Array, from: number, to: number, amount: number) {
    resource[from] -= amount;
    resource[to] += amount;
  }

  private attack(slot: number, prey: number) {
    const { state } = this;
    const { energy, minerals } = state;
    const { attackGain, attackShare, armorCost } = this.config.rules;
    const armor = minerals[prey] - minerals[slot];
    let spent = 0;
    if (armor <= 0) {
      minerals[slot] = -armor;
    } else {
      minerals[slot] = 0;
      spent = armorCost * armor;
      if (energy[slot] < spent) {
        // После траты на укус энергия может быть меньше 0: броню она не наращивает
        minerals[prey] = armor - Math.floor(Math.max(0, energy[slot]) / armorCost);
        energy[slot] = 0;
        return;
      }
    }
    const gain = attackGain + Math.floor((energy[prey] * attackShare) / 100);
    state.removeBot(prey);
    energy[slot] += gain - spent;
    state.diet[slot * DIET_CHANNELS + DIET.prey] += Math.max(0, gain - spent);
  }

  private attackGenome(slot: number) {
    const { state } = this;
    const cell = state.neighbor(state.cell[slot], state.direction[slot]);
    if (cell === WALL || state.grid[cell] <= 0) return;
    state.energy[slot] -= this.config.rules.genomeAttackCost;
    if (state.energy[slot] > 0) state.mutate(state.grid[cell] - 1, this.random);
  }

  private divide(slot: number) {
    const { state, random } = this;
    const { energy, minerals, genome } = state;
    energy[slot] -= this.config.rules.divideCost;
    if (energy[slot] <= 0) return;
    const cell = state.emptyNeighbor(state.cell[slot], state.direction[slot]);
    if (cell === WALL) {
      energy[slot] = 0;
      return;
    }

    const childEnergy = Math.floor(energy[slot] / 2);
    const childMinerals = Math.floor(minerals[slot] / 2);
    energy[slot] -= childEnergy;
    minerals[slot] -= childMinerals;
    const child = state.addBot(cell, random.below(DIRECTIONS), childEnergy, childMinerals);
    const from = slot * GENOME_LENGTH;
    const to = child * GENOME_LENGTH;
    for (let i = 0; i < GENOME_LENGTH; i++) genome[to + i] = genome[from + i];
    if (random.chance(this.live.mutationChance)) state.mutate(child, random);
    this.chooseFamily(child, state.family[slot]);
    // Делить было нечего: родителю досталась последняя единица энергии
    if (childEnergy === 0) state.killBot(child);
  }

  private chooseFamily(child: number, family: number) {
    const { state } = this;
    if (state.distanceToFounder(child, family) <= this.config.rules.familyDistance) {
      state.joinFamily(child, family);
      return;
    }
    const color = family * COLOR_CHANNELS;
    const red = this.shiftColor(state.familyColor[color]);
    const green = this.shiftColor(state.familyColor[color + 1]);
    const blue = this.shiftColor(state.familyColor[color + 2]);
    state.foundFamily(child, red, green, blue);
  }

  private shiftColor(value: number): number {
    const { familyColorShift } = this.config.rules;
    const shifted = value + this.random.below(2 * familyColorShift + 1) - familyColorShift;
    return Math.max(0, Math.min(255, shifted));
  }
}
