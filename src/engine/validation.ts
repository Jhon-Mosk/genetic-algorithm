import {
  DEFAULT_CONFIG,
  LIMITS,
  type LiveSettings,
  type Range,
  type Rules,
  type WorldConfig,
} from '#/src/engine/config.ts';
import type { Intervention } from '#/src/engine/engine.ts';

const LIVE_NAMES = Object.keys(DEFAULT_CONFIG.live) as (keyof LiveSettings)[];
const RULE_NAMES = Object.keys(DEFAULT_CONFIG.rules) as (keyof Rules)[];
const PERCENTS: ReadonlySet<keyof Rules> = new Set<keyof Rules>([
  'attackShare',
  'giveShare',
  'nightLight',
  'infectionChance',
  'meteoriteRim',
]);
/** Первый бот рождается живым, эпидемия кого-то заражает, на остальные числа движок делит. */
const AT_LEAST_ONE: ReadonlySet<keyof Rules> = new Set<keyof Rules>([
  'startEnergy',
  'epidemicStart',
  'dayLength',
  'lightRange',
  'mineralRange',
  'armorCost',
]);

function checkInteger(name: string, value: unknown, { min, max }: Range): number {
  if (!Number.isSafeInteger(value) || (value as number) < min || (value as number) > max) {
    throw new RangeError(`${name}: нужно целое число от ${min} до ${max}, получено ${value}`);
  }
  return value as number;
}

const checkLimit = (name: keyof typeof LIMITS, value: unknown) =>
  checkInteger(name, value, LIMITS[name]);

/** Проверяет настройки и возвращает неизменяемую копию. */
export function checkConfig(config: WorldConfig): WorldConfig {
  const live = {} as LiveSettings;
  for (const name of LIVE_NAMES) live[name] = checkLimit(name, config.live[name]);
  const rules = {} as Rules;
  for (const name of RULE_NAMES) {
    const { min, max } = PERCENTS.has(name) ? LIMITS.rulePercent : LIMITS.rule;
    const range = { min: AT_LEAST_ONE.has(name) ? 1 : min, max };
    rules[name] = checkInteger(name, config.rules[name], range);
  }
  return Object.freeze({
    seed: checkLimit('seed', config.seed),
    width: checkLimit('width', config.width),
    height: checkLimit('height', config.height),
    turnCost: checkLimit('turnCost', config.turnCost),
    live: Object.freeze(live),
    rules: Object.freeze(rules),
  });
}

/** Проверяет вмешательство и возвращает замороженную копию для журнала. */
export function checkIntervention(action: Intervention, config: WorldConfig): Intervention {
  switch (action.type) {
    case 'settings': {
      const changes: Partial<LiveSettings> = {};
      for (const [key, value] of Object.entries(action.changes)) {
        const name = LIVE_NAMES.find((known) => known === key);
        if (!name) throw new RangeError(`Неизвестная настройка: ${key}`);
        changes[name] = checkLimit(name, value);
      }
      return Object.freeze({ type: 'settings', changes: Object.freeze(changes) });
    }
    case 'meteorite':
      return Object.freeze({
        type: 'meteorite',
        x: checkInteger('x', action.x, { min: 0, max: config.width - 1 }),
        y: checkInteger('y', action.y, { min: 0, max: config.height - 1 }),
        radius: checkLimit('meteoriteRadius', action.radius),
      });
    case 'epidemic':
    case 'reseed':
      return Object.freeze({ type: action.type });
    default:
      throw new RangeError(`Неизвестное вмешательство: ${(action as { type: unknown }).type}`);
  }
}
