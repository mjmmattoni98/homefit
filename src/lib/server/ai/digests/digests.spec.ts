import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	dailyGoal,
	dailyGoalEntry,
	dailyGoalSchedule,
	dailyGoalTarget,
	sleepRecord,
	workout,
	workoutSet
} from '../../db/schema';
import { createTestDatabase, createUser, type TestDatabase } from '../../testing/database';
import { buildChatTools } from '../chat';
import { buildExerciseDigest } from './exercise';
import { fingerprint } from './fingerprint';
import { buildGoalsDigest } from './goals';
import { buildSleepDigest } from './sleep';
import { buildWeeklyDigest } from './weekly';

describe('AI digests', () => {
	let test: TestDatabase;
	let userId: string;

	beforeEach(async () => {
		test = await createTestDatabase();
		userId = await createUser(test.db);
	});

	afterEach(async () => {
		await test.close();
	});

	async function seedFitnessData() {
		await test.db.insert(sleepRecord).values({
			userId,
			wentToBed: new Date('2026-12-15T22:30:00Z'),
			wokeUp: new Date('2026-12-16T06:30:00Z'),
			sleepQuality: 82,
			timeInBedSeconds: 8 * 3600,
			timeAsleepSeconds: 7.25 * 3600,
			asleepAfterSeconds: 15 * 60,
			regularity: 75,
			didSnore: false,
			snoreTimeSeconds: 0,
			movementsPerHour: 2,
			notes: ['Late meal']
		});
		const [session] = await test.db
			.insert(workout)
			.values({
				userId,
				title: 'Push',
				startTime: new Date('2026-12-16T18:00:00Z'),
				endTime: new Date('2026-12-16T19:00:00Z')
			})
			.returning({ id: workout.id });
		await test.db.insert(workoutSet).values({
			workoutId: session.id,
			userId,
			startTime: new Date('2026-12-16T18:00:00Z'),
			exerciseTitle: 'Bench Press',
			setIndex: 1,
			setType: 'normal',
			weightKg: 80,
			reps: 5,
			rpe: 8
		});
		const [goal] = await test.db
			.insert(dailyGoal)
			.values({ userId, name: 'Walk', unit: 'minutes', sortOrder: 0 })
			.returning({ id: dailyGoal.id });
		await test.db.insert(dailyGoalTarget).values({
			goalId: goal.id,
			effectiveFrom: '2026-12-01',
			target: 20
		});
		await test.db.insert(dailyGoalSchedule).values({
			userId,
			effectiveFrom: '2026-12-01',
			weekdays: 127
		});
		await test.db.insert(dailyGoalEntry).values({
			goalId: goal.id,
			userId,
			day: '2026-12-16',
			amount: 20
		});
	}

	it('fingerprints plain data independent of object key order', () => {
		expect(fingerprint({ b: 2, a: { d: 4, c: 3 } })).toBe(fingerprint({ a: { c: 3, d: 4 }, b: 2 }));
		expect(fingerprint({ b: 2, a: 1 })).toHaveLength(64);
	});

	it('reports a week in progress only up to today, against a typical week', async () => {
		await seedFitnessData();
		const partial = await buildWeeklyDigest(test.db, userId, 'UTC', '2026-12-14', '2026-12-16');
		expect(partial.data).toMatchObject({
			week: { inProgress: true, daysElapsed: 3 },
			current: { from: '2026-12-14', to: '2026-12-16', workouts: 1 }
		});
		const next = await buildWeeklyDigest(test.db, userId, 'UTC', '2026-12-21', '2026-12-27');
		expect(next.data).toMatchObject({
			week: { inProgress: false, daysElapsed: 7 },
			// One 400 kg workout in the four weeks before is 100 kg in a typical one.
			typicalPreviousWeek: { workouts: 0.3, volumeKg: 100 }
		});
	});

	it('counts the last day of a finished week as missed, and of the current one as open', async () => {
		await seedFitnessData();
		const { data: onSunday } = await buildWeeklyDigest(
			test.db,
			userId,
			'UTC',
			'2026-12-14',
			'2026-12-20'
		);
		expect(onSunday).toMatchObject({ goalCompletion: { completeDays: 1, plannedDaysSoFar: 6 } });
		const { data: onMonday } = await buildWeeklyDigest(
			test.db,
			userId,
			'UTC',
			'2026-12-14',
			'2026-12-21'
		);
		expect(onMonday).toMatchObject({ goalCompletion: { completeDays: 1, plannedDaysSoFar: 7 } });
	});

	it('dates exercise sessions by the local day', async () => {
		await seedFitnessData();
		// The workout starts at 18:00 UTC, which is already the 17th in Tokyo.
		const { data } = await buildExerciseDigest(test.db, userId, 'Bench Press', 'Asia/Tokyo');
		expect(data).toMatchObject({
			repMaxes: expect.arrayContaining([expect.objectContaining({ date: '2026-12-17' })]),
			recentSessions: [{ date: '2026-12-17' }]
		});
		const { listExercises } = buildChatTools(test.db, userId, 'Asia/Tokyo', '2026-12-17');
		expect(
			await listExercises.execute?.({}, { toolCallId: 'call-1', messages: [], context: {} })
		).toMatchObject([{ title: 'Bench Press', lastPerformed: '2026-12-17' }]);
	});

	it('marks a digest empty without treating a missing row as AI data', async () => {
		const digest = await buildSleepDigest(
			test.db,
			userId,
			'UTC',
			7,
			new Date('2026-12-21T12:00:00Z')
		);
		expect(digest.empty).toBe(true);
		expect(digest.data).toMatchObject({ from: '2026-12-15', to: '2026-12-21' });
	});

	it('builds compact sleep, exercise, goals, and weekly digests', async () => {
		await seedFitnessData();
		const sleep = await buildSleepDigest(
			test.db,
			userId,
			'UTC',
			7,
			new Date('2026-12-21T12:00:00Z')
		);
		const exercise = await buildExerciseDigest(test.db, userId, 'Bench Press', 'UTC');
		const goals = await buildGoalsDigest(test.db, userId, '2026-12-20', 'UTC');
		const weekly = await buildWeeklyDigest(test.db, userId, 'UTC', '2026-12-14');

		expect(sleep.empty).toBe(false);
		expect(sleep.data).toMatchObject({
			sleep: { sleepCycleNights: 1, qualityAverage: 82, asleepHours: 7.25 },
			training: { workouts: 1, trainingDays: 1, volumeKg: 400 }
		});
		expect(exercise.data).toMatchObject({
			exercise: 'Bench Press',
			mode: 'weighted',
			sessionCount: 1,
			heaviestWeightKg: 80
		});
		expect(goals.data).toMatchObject({
			goals: [{ name: 'Walk', unit: 'minutes', target: 20 }],
			history: { completedDays: 1 }
		});
		expect(weekly.empty).toBe(false);
		expect(weekly.data).toMatchObject({
			week: { from: '2026-12-14', to: '2026-12-20' },
			current: { nights: 1, workouts: 1, volumeKg: 400 },
			training: {
				topExercises: [{ exercise: 'Bench Press', sessions: 1 }]
			}
		});
		for (const digest of [sleep, exercise, goals, weekly]) {
			const json = JSON.stringify(digest.data);
			expect(json).not.toContain(userId);
			expect(json).not.toContain('payload');
		}
	});
});
