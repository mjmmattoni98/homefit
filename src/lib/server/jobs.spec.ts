import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from './db/types';
import type { AiConfig } from './ai/config';

const jobs = vi.hoisted(() => ({
	created: [] as string[],
	updated: [] as string[],
	scheduled: [] as string[],
	worked: [] as string[],
	started: 0,
	stopped: 0
}));

vi.mock('pg-boss', () => ({
	PgBoss: class {
		on() {}
		async start() {
			jobs.started += 1;
		}
		async createQueue(name: string) {
			jobs.created.push(name);
		}
		async updateQueue(name: string) {
			jobs.updated.push(name);
		}
		async schedule(name: string) {
			jobs.scheduled.push(name);
		}
		async work(name: string) {
			jobs.worked.push(name);
		}
		async send() {}
		async stop() {
			jobs.stopped += 1;
		}
	}
}));

import { startJobs, stopJobs } from './jobs';

const ai = {
	modelId: 'test/model',
	dailyLimit: 50,
	getGateway: async () => {
		throw new Error('not used');
	},
	getModel: async () => {
		throw new Error('not used');
	}
} satisfies AiConfig;

describe('background jobs', () => {
	beforeEach(async () => {
		await stopJobs();
		jobs.created.length = 0;
		jobs.updated.length = 0;
		jobs.scheduled.length = 0;
		jobs.worked.length = 0;
		jobs.started = 0;
		jobs.stopped = 0;
	});

	it('starts the AI worker without creating Google Health queues', async () => {
		await startJobs({
			connectionString: 'postgres://unused',
			db: {} as Database,
			googleHealth: null,
			ai,
			worker: true
		});
		expect(jobs.started).toBe(1);
		expect(jobs.created).toEqual(['ai-weekly']);
		expect(jobs.updated).toEqual([]);
		expect(jobs.scheduled).toEqual(['ai-weekly']);
		expect(jobs.worked).toEqual(['ai-weekly']);
		await stopJobs();
		expect(jobs.stopped).toBe(1);
	});

	it('does not start pg-boss when neither optional integration is configured', async () => {
		await startJobs({
			connectionString: 'postgres://unused',
			db: {} as Database,
			googleHealth: null,
			ai: null,
			worker: true
		});
		expect(jobs.started).toBe(0);
	});
});
