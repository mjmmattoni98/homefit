import * as v from 'valibot';

export const finite = v.pipe(v.number(), v.finite());
export const timestamp = v.pipe(finite, v.minValue(-8.64e15), v.maxValue(8.64e15));
export const nonnegative = v.pipe(finite, v.minValue(0));
export const text = (max: number) => v.pipe(v.string(), v.maxLength(max));
