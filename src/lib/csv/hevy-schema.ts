import * as v from 'valibot';

const finite = v.pipe(v.number(), v.finite());
const timestamp = v.pipe(finite, v.minValue(-8.64e15), v.maxValue(8.64e15));
const nonnegative = v.pipe(finite, v.minValue(0));
const whole = v.pipe(nonnegative, v.integer());
const text = (max: number) => v.pipe(v.string(), v.maxLength(max));
const name = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(500));

export const MAX_WORKOUT_SETS = 500;

export const workoutSetSchema = v.object({
	exerciseTitle: name,
	setIndex: whole,
	setType: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(100)),
	weightKg: v.optional(nonnegative),
	reps: v.optional(whole),
	distanceKm: v.optional(nonnegative),
	durationSeconds: v.optional(nonnegative),
	rpe: v.optional(v.pipe(nonnegative, v.maxValue(10))),
	supersetId: v.optional(text(100)),
	exerciseNotes: v.optional(text(2_000))
});

const workoutHeaderFields = {
	title: name,
	startTime: timestamp,
	endTime: timestamp,
	description: v.optional(text(2_000))
};

const END_ORDER_ERROR = 'Workout end must not precede its start';

/** Header-only validation used once per workout while streaming CSV set rows. */
export const workoutHeaderSchema = v.pipe(
	v.object(workoutHeaderFields),
	// Hevy exports minute precision, so a short workout can start and end in the same minute.
	v.check((workout) => workout.endTime >= workout.startTime, END_ORDER_ERROR)
);

/** Shared validation for Hevy files and the remote import boundary. */
export const workoutSchema = v.pipe(
	v.object({
		...workoutHeaderFields,
		sets: v.pipe(v.array(workoutSetSchema), v.minLength(1), v.maxLength(MAX_WORKOUT_SETS))
	}),
	v.check((workout) => workout.endTime >= workout.startTime, END_ORDER_ERROR)
);

export type ParsedWorkout = v.InferOutput<typeof workoutSchema>;
export type ParsedSet = ParsedWorkout['sets'][number];
