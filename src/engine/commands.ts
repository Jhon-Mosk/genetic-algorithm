/** Длина генома. Гены: целые числа от 0 до GENOME_LENGTH - 1. */
export const GENOME_LENGTH = 64;

/**
 * Числа генома, которые бот понимает как команду. Любое другое число: переход, указатель
 * сдвигается на это число. Коды попадают в карточку бота и записанные миры, поэтому после
 * этапа 1 их не меняем.
 */
export const COMMANDS = {
  turn: 32,
  move: 33,
  photosynthesize: 34,
  /** Переработать минералы в энергию. */
  digestMinerals: 35,
  /** Съесть останки впереди или атаковать бота. */
  eat: 36,
  look: 37,
  /** Поделиться с соседом, если у него меньше. */
  share: 38,
  /** Отдать соседу часть безусловно. */
  give: 39,
  checkElevation: 40,
  checkEnergy: 41,
  checkMinerals: 42,
  checkSurroundings: 43,
  divide: 44,
  /** Изменить случайный ген у себя. */
  mutate: 45,
  /** Изменить случайный ген у соседа. */
  attackGenome: 46,
} as const;

export type CommandName = keyof typeof COMMANDS;

/** Команды, которые прерывают ход. */
export const TURN_ENDING_COMMANDS: ReadonlySet<CommandName> = new Set<CommandName>([
  'move',
  'photosynthesize',
  'digestMinerals',
  'eat',
  'divide',
  'attackGenome',
]);
