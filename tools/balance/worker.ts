import { parentPort } from 'node:worker_threads';
import { type Job, simulate } from '#/tools/balance/simulate.ts';

parentPort?.on('message', (job: Job) => parentPort?.postMessage(simulate(job)));
