import { DEFAULT_CONFIG, type Intervention, LIMITS, type WorldConfig } from '#/src/engine/index.ts';

/** Больше потоков не берём: на компьютере работает человек. */
export const MAX_THREADS = 6;
const DEFAULT_THREADS = 4;

/** Метеорит без координат бьёт наибольшим радиусом в самое людное место на этот ход. */
export type Action = Intervention | { type: 'meteorite-max' };

export interface Scheduled {
  tick: number;
  action: Action;
}

export interface Variant {
  name: string;
  config: WorldConfig;
}

export interface Options {
  maps: number[];
  ticks: number;
  threads: number;
  /** Что сравниваем. Без --variant один вариант из стартовых настроек и --set. */
  variants: Variant[];
  interventions: Scheduled[];
  /** Куда записать все замеры в JSON. */
  out?: string;
}

export const HELP = `pnpm balance [параметры]
  --maps 1-10          номера карт: 1-10 или 1,3,5 (по умолчанию 1-10)
  --ticks 50000        сколько ходов считать
  --threads 4          потоков, не больше ${MAX_THREADS}
  --set имя=число,...  заменить числа настроек: lightMax=16,turnCost=2,mutationChance=10
  --variant имя:...    вариант для сравнения, числа как в --set; можно повторять
  --at ход:действие    вмешательство, можно повторять:
                         20000:epidemic
                         30000:meteorite              наибольший радиус по самому людному месту
                         30000:meteorite:x,y,радиус
                         100:settings:light=150
  --out файл.json      сохранить все замеры`;

function integer(text: string, what: string): number {
  const value = Number(text);
  if (text.trim() === '' || !Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${what}: нужно целое неотрицательное число, получено «${text}»`);
  }
  return value;
}

export function parseMaps(text: string): number[] {
  const maps = new Set<number>();
  for (const part of text.split(',')) {
    const [from, to = from, extra] = part.split('-');
    const first = integer(from, 'Номер карты');
    const last = integer(to, 'Номер карты');
    if (extra !== undefined || last < first) throw new RangeError(`Неверный ряд карт: ${part}`);
    for (let map = first; map <= last; map++) maps.add(map);
  }
  return [...maps];
}

function parseAssignments(text: string): [string, number][] {
  return text
    .split(',')
    .filter((part) => part !== '')
    .map((part) => {
      const [name, value = ''] = part.split('=');
      return [name, integer(value, name)];
    });
}

/** Имена чисел не пересекаются, поэтому пишутся без раздела: lightMax, light, turnCost. */
export function applyOverrides(base: WorldConfig, text: string): WorldConfig {
  const config = { ...base, live: { ...base.live }, rules: { ...base.rules } };
  for (const [name, value] of parseAssignments(text)) {
    if (name in config.live) config.live[name as keyof WorldConfig['live']] = value;
    else if (name in config.rules) config.rules[name as keyof WorldConfig['rules']] = value;
    else if (name === 'turnCost' || name === 'width' || name === 'height') config[name] = value;
    else throw new RangeError(`Неизвестное число настроек: ${name}`);
  }
  return config;
}

export function parseIntervention(text: string): Scheduled {
  const [tickText, type, ...rest] = text.split(':');
  const tick = integer(tickText, 'Ход вмешательства');
  const details = rest.join(':');
  if (type === 'epidemic' || type === 'reseed') return { tick, action: { type } };
  if (type === 'settings') {
    const changes = Object.fromEntries(parseAssignments(details));
    return { tick, action: { type, changes } };
  }
  if (type === 'meteorite') {
    if (details === '') return { tick, action: { type: 'meteorite-max' } };
    const [x, y, radius = String(LIMITS.meteoriteRadius.max)] = details.split(',');
    return {
      tick,
      action: {
        type,
        x: integer(x, 'x'),
        y: integer(y ?? '', 'y'),
        radius: integer(radius, 'Радиус'),
      },
    };
  }
  throw new RangeError(`Неизвестное вмешательство: ${text}`);
}

export function parseArgs(args: readonly string[]): Options {
  let maps = parseMaps('1-10');
  let ticks = 50_000;
  let threads = DEFAULT_THREADS;
  let base = DEFAULT_CONFIG;
  let out: string | undefined;
  const variants: [name: string, overrides: string][] = [];
  const interventions: Scheduled[] = [];

  for (let i = 0; i < args.length; i += 2) {
    const [flag, value] = [args[i], args[i + 1]];
    if (value === undefined) throw new RangeError(`У параметра ${flag} нет значения`);
    if (flag === '--maps') maps = parseMaps(value);
    else if (flag === '--ticks') ticks = integer(value, 'Число ходов');
    else if (flag === '--threads') threads = integer(value, 'Число потоков');
    else if (flag === '--set') base = applyOverrides(base, value);
    else if (flag === '--at') interventions.push(parseIntervention(value));
    else if (flag === '--out') out = value;
    else if (flag === '--variant') {
      const [name, overrides = ''] = value.split(':');
      variants.push([name, overrides]);
    } else throw new RangeError(`Неизвестный параметр: ${flag}`);
  }
  if (threads < 1 || threads > MAX_THREADS) {
    throw new RangeError(`Число потоков: от 1 до ${MAX_THREADS}`);
  }

  interventions.sort((a, b) => a.tick - b.tick);
  return {
    maps,
    ticks,
    threads,
    out,
    interventions,
    variants: (variants.length > 0 ? variants : [['настройки', ''] as const]).map(
      ([name, overrides]) => ({ name, config: applyOverrides(base, overrides) }),
    ),
  };
}
