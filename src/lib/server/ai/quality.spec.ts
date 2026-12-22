import { describe, expect, it } from 'vitest';
import { findWritingProblem } from './quality';

const answer = (overrides: object = {}) => ({
	headline: 'You slept a little better this week.',
	points: [
		{ text: 'Your sleep quality averaged 83%.', confidence: 'low' as const },
		{ text: 'You trained once, as in a typical week.', confidence: 'low' as const },
		{ text: 'You walked about 5,300 steps a day.', confidence: 'high' as const }
	],
	suggestions: ['Keep the Tuesday rest day', 'Try lights out by 23:15'],
	...overrides
});
const goal = (overrides: object = {}) => ({
	suggestions: [
		{
			id: '11111111-1111-4111-8111-111111111111',
			name: 'Mobility',
			unit: 'minutes' as const,
			target: 5,
			reason: 'A short habit fits around your training.',
			...overrides
		}
	]
});

describe('findWritingProblem', () => {
	it('accepts readable answers', () => {
		expect(findWritingProblem('weekly', answer(), '')).toBeNull();
		expect(findWritingProblem('goals', goal(), '')).toBeNull();
	});

	// Each of these came back from a real model and fits the schema.
	it.each([
		{ headline: '…' },
		{ suggestions: ['Log your sleep', 'medical_note'] },
		{
			suggestions: [
				'Log your sleep',
				"low_confidence_flags_optional? Actually final should be direct. Let's craft final answer"
			]
		}
	])('rejects placeholders and planning notes: %j', (overrides) => {
		expect(findWritingProblem('sleep', answer(overrides), '')).not.toBeNull();
	});

	it('rejects text cut off at the length limit', () => {
		const cut = `${'You trained steadily and '.repeat(8)}`.slice(0, 200);
		expect(findWritingProblem('goals', goal({ reason: cut }), '')).toMatch(/^cut off/);
		expect(findWritingProblem('goals', goal({ reason: `${cut.slice(0, 199)}.` }), '')).toBeNull();
	});

	it.each([
		{ unit: 'seconds', target: 4 },
		{ unit: 'reps', target: 2 }
	])('rejects a number of sets in the wrong unit: %j', (overrides) => {
		expect(findWritingProblem('goals', goal(overrides), '')).toMatch(/^implausible/);
	});

	it('allows names the person wrote themselves', () => {
		const own = answer({ headline: 'Your leg_day sessions are going well.' });
		expect(findWritingProblem('exercise', own, '{"exercise":"leg_day"}')).toBeNull();
		expect(findWritingProblem('exercise', own, '{}')).toMatch(/^identifier/);
	});
});
