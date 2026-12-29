import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { Job, WorldResult } from '#/tools/balance/simulate.ts';

/** Считает миры в отдельных потоках. Порядок результатов тот же, что у заданий. */
export async function runJobs(
  jobs: readonly Job[],
  threads: number,
  onDone?: (result: WorldResult, index: number) => void,
): Promise<WorldResult[]> {
  const script = fileURLToPath(import.meta.resolve('#/tools/balance/worker.ts'));
  const results: WorldResult[] = new Array(jobs.length);
  let next = 0;

  const work = async () => {
    const worker = new Worker(script);
    try {
      while (next < jobs.length) {
        const index = next++;
        results[index] = await new Promise<WorldResult>((resolve, reject) => {
          worker.removeAllListeners();
          worker.once('message', resolve);
          worker.once('error', reject);
          worker.postMessage(jobs[index]);
        });
        onDone?.(results[index], index);
      }
    } finally {
      await worker.terminate();
    }
  };

  await Promise.all(Array.from({ length: Math.min(threads, jobs.length) }, work));
  return results;
}
