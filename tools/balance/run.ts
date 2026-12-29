import { writeFileSync } from 'node:fs';
import { HELP, parseArgs } from '#/tools/balance/args.ts';
import { judge, summarize } from '#/tools/balance/criteria.ts';
import { runJobs } from '#/tools/balance/pool.ts';
import { formatTable, formatVerdicts } from '#/tools/balance/report.ts';

const args = process.argv.slice(2).filter((arg) => arg !== '--');
if (args.includes('--help')) {
  console.log(HELP);
  process.exit(0);
}
const { maps, ticks, threads, variants, interventions, out } = parseArgs(args);

const jobs = variants.flatMap(({ config }) =>
  maps.map((seed) => ({ config: { ...config, seed }, ticks, interventions })),
);
const started = performance.now();
let done = 0;
const results = await runJobs(jobs, threads, (result, index) => {
  const { name } = variants[Math.floor(index / maps.length)];
  console.error(`[${++done}/${jobs.length}] ${name}, карта ${result.map}`);
});

const report = variants.map((variant, i) => {
  const worlds = results.slice(i * maps.length, (i + 1) * maps.length);
  const summaries = worlds.map(summarize);
  const verdicts = judge(summaries, ticks, interventions.length > 0);
  console.log(`\n=== ${variant.name}, ${ticks} ходов ===`);
  console.log(formatTable(summaries));
  console.log(formatVerdicts(verdicts));
  for (const { map, meteorites } of worlds) {
    for (const m of meteorites) {
      console.log(
        `  Карта ${map}: метеорит на ходу ${m.tick} в ${m.x},${m.y}: ${m.before} → ${m.after}`,
      );
    }
  }
  return { ...variant, verdicts, summaries, worlds };
});

console.log(`\nВсего ${((performance.now() - started) / 1000).toFixed(0)} с, потоков: ${threads}`);
if (out) writeFileSync(out, JSON.stringify({ ticks, interventions, variants: report }));
