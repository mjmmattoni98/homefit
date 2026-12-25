interface ChartLayout {
	/** Space left of the first column and right of the last one, in pixels. */
	left: number;
	right: number;
	readoutWidth: number;
	/** Distance from a column's centre to its readout; the column's edge plus 10px by default. */
	readoutGap?: () => number;
	/** Narrowest space for one label on the x axis. */
	tickWidth?: () => number;
}

/**
 * Columns of a hand-drawn chart and the one being inspected, with the mouse or the keyboard.
 * `SliderChart` connects it to the page.
 */
export class ChartCursor<T> {
	/** Rendered width in pixels, or 0 before the first layout. */
	width = $state(0);
	active = $state<number | null>(null);

	#points: () => readonly T[];
	#layout: ChartLayout;
	#chosenByKeyboard = false;

	constructor(points: () => readonly T[], layout: ChartLayout) {
		this.#points = points;
		this.#layout = layout;
	}

	readonly #innerWidth = $derived.by(() =>
		Math.max(0, this.width - this.#layout.left - this.#layout.right)
	);

	/** Width of one column. */
	readonly step = $derived.by(() => {
		const count = this.#points().length;
		return count === 0 ? 0 : this.#innerWidth / count;
	});

	readonly last = $derived.by(() => this.#points().length - 1);

	readonly activePoint = $derived.by(() =>
		this.active === null ? null : (this.#points()[this.active] ?? null)
	);

	/** The inspected point, or the newest one, for the text a screen reader announces. */
	readonly announcedPoint = $derived.by(() => this.#points().at(this.active ?? -1));

	/** The points that get a label, spread so that labels never overlap. */
	readonly xTicks = $derived.by(() => {
		const count = Math.max(2, Math.floor(this.#innerWidth / (this.#layout.tickWidth?.() ?? 96)));
		const stride = Math.max(1, Math.ceil(this.#points().length / count));
		return this.#points().flatMap((point, index) =>
			index % stride === 0 ? [{ point, index }] : []
		);
	});

	/** Left edge of the readout: beside the column, on whichever side has room. */
	readonly readoutLeft = $derived.by(() => {
		if (this.active === null) return 0;
		const { readoutWidth, readoutGap } = this.#layout;
		const gap = readoutGap?.() ?? this.step / 2 + 10;
		const right = this.x(this.active) + gap;
		return right + readoutWidth <= this.width
			? right
			: Math.max(0, this.x(this.active) - gap - readoutWidth);
	});

	/** Centre of a column. */
	x = (index: number): number => this.#layout.left + (index + 0.5) * this.step;

	onpointer = (event: PointerEvent & { currentTarget: SVGSVGElement }): void => {
		if (this.last < 0) return;
		const offset =
			event.clientX - event.currentTarget.getBoundingClientRect().left - this.#layout.left;
		this.active = Math.min(this.last, Math.max(0, Math.floor(offset / this.step)));
		this.#chosenByKeyboard = false;
	};

	// Browsers also send pointerleave when the page moves under a mouse that is not moving.
	// That must not clear the point a keyboard user is reading.
	onpointerleave = (): void => {
		if (!this.#chosenByKeyboard) this.active = null;
	};

	onfocus = (): void => {
		this.active ??= this.last;
	};

	onblur = (): void => {
		this.active = null;
	};

	onkeydown = (event: KeyboardEvent): void => {
		if (this.last < 0) return;
		const current = this.active ?? this.last;
		const targets: Partial<Record<string, number>> = {
			ArrowLeft: current - 1,
			ArrowRight: current + 1,
			Home: 0,
			End: this.last
		};
		const next = targets[event.key];
		if (next === undefined) return;
		event.preventDefault();
		this.active = Math.min(this.last, Math.max(0, next));
		this.#chosenByKeyboard = true;
	};
}
