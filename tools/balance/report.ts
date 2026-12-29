import type { MapSummary, Verdict } from '#/tools/balance/criteria.ts';

const percent = (value: number) => `${Math.round(value * 100)}`;
const mark = (value: boolean) => (value ? 'да' : 'нет');

export function formatTable(maps: readonly MapSummary[]): string {
  const header = [
    'карта',
    'жива',
    '1000 на',
    'средн.',
    'мин.',
    'свет/мин/ост/добыча %',
    'хищн.',
    'семей',
    'крит.2',
    'крит.5',
    'болели %',
    'ходов/с',
  ];
  const rows = maps.map((s) => [
    String(s.map),
    mark(s.alive),
    s.thousandAt === null ? '—' : String(s.thousandAt),
    String(Math.round(s.meanPopulation)),
    String(s.minPopulation),
    s.dietShare.map(percent).join('/'),
    String(Math.round(s.meanPredators)),
    String(Math.round(s.meanFamilies)),
    mark(s.predators),
    mark(s.diverse),
    s.infectedShare === null ? '—' : percent(s.infectedShare),
    String(Math.round(s.ticksPerSecond)),
  ]);
  const widths = header.map((title, i) => Math.max(title.length, ...rows.map((r) => r[i].length)));
  return [header, ...rows]
    .map((row) => row.map((value, i) => value.padStart(widths[i])).join('  '))
    .join('\n');
}

export function formatVerdicts(verdicts: readonly Verdict[]): string {
  return verdicts
    .map(({ criterion, title, passed, detail }) => {
      const result = passed === null ? 'не проверен' : passed ? 'выполнен' : 'НЕ выполнен';
      return `  ${criterion}. ${title}: ${result} (${detail})`;
    })
    .join('\n');
}
