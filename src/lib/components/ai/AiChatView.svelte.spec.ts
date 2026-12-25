import { page } from 'vitest/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { setLocale } from '#lib/paraglide/runtime.js';
import AiChatView from './AiChatView.svelte';
import '../../../routes/layout.css';

const CHAT = '22222222-2222-4222-8222-222222222222';
const answer = (index: number) => [
	{ id: `q${index}`, role: 'user', parts: [{ type: 'text', text: `Question ${index}` }] },
	{
		id: `a${index}`,
		role: 'assistant',
		parts: [
			{ type: 'tool-compareSleep', toolCallId: `t${index}`, state: 'output-available' },
			{ type: 'text', text: `Answer ${index}. ${'A line about your sleep. '.repeat(30)}` }
		]
	}
];
const mocks = vi.hoisted(() => ({
	remove: vi.fn(),
	goto: vi.fn(),
	messages: [] as unknown[],
	loadError: undefined as unknown,
	status: undefined as unknown,
	statusError: undefined as unknown
}));

vi.mock('$app/navigation', () => ({ goto: mocks.goto }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('#lib/remote/ai.remote.js', () => ({
	getAiStatus: () => ({
		current: mocks.status,
		ready: mocks.status !== undefined,
		error: mocks.statusError
	}),
	listChats: () => ({
		current: [{ id: CHAT, title: 'Leg day and sleep', updatedAt: new Date('2026-12-20') }],
		ready: true,
		refresh: vi.fn()
	}),
	getChat: () =>
		mocks.loadError === undefined
			? { current: { messages: mocks.messages }, ready: true, error: undefined }
			: { current: undefined, ready: false, error: mocks.loadError },
	deleteChat: (id: string) => {
		const result = Promise.resolve(mocks.remove(id));
		return Object.assign(result, { updates: () => result });
	}
}));

/** Answers each request with a stream the test writes to. */
function stubStream(headers: Record<string, string> = {}) {
	const stream = { push: (_event: object) => {}, end: () => {}, fail: () => {} };
	vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
		const encoder = new TextEncoder();
		const body = new ReadableStream({
			start(controller) {
				stream.push = (event) =>
					controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
				stream.end = () => controller.close();
				stream.fail = () => controller.error(new TypeError('network error'));
				init.signal?.addEventListener('abort', () =>
					controller.error(new DOMException('Aborted', 'AbortError'))
				);
			}
		});
		return new Response(body, { headers: { 'content-type': 'text/event-stream', ...headers } });
	});
	return stream;
}

const fromEnd = () =>
	document.documentElement.scrollHeight - window.innerHeight - Math.round(window.scrollY);

describe('AI chat', () => {
	beforeEach(async () => {
		mocks.remove.mockReset();
		mocks.goto.mockReset();
		mocks.loadError = undefined;
		mocks.statusError = undefined;
		mocks.status = { configured: true, enabled: true, remaining: 4, limit: 50 };
		mocks.messages = answer(1);
		await page.viewport(1280, 800);
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		setLocale('en', { reload: false });
	});

	it('lets the reader write again after an answer fails', async () => {
		const fetch = vi.fn(async () => new Response('busy', { status: 502 }));
		vi.stubGlobal('fetch', fetch);
		render(AiChatView, { chatId: CHAT });
		const box = page.getByRole('textbox');
		const send = page.getByRole('button', { name: 'Send' });
		await box.fill('How did I sleep?');
		await send.click();
		await expect.element(page.getByRole('alert')).toBeVisible();

		await box.fill('And last week?');
		await send.click();
		await expect.poll(() => fetch.mock.calls.length).toBe(2);
	});

	describe('the first answer of a new chat', () => {
		async function ask() {
			const stream = stubStream({ 'X-Chat-Id': CHAT });
			render(AiChatView);
			await page.getByRole('textbox').fill('How did I sleep?');
			await page.getByRole('button', { name: 'Send' }).click();
			await expect.element(page.getByText('How did I sleep?')).toBeVisible();
			stream.push({ type: 'start', messageId: 'new' });
			stream.push({ type: 'text-start', id: 'x' });
			stream.push({ type: 'text-delta', id: 'x', delta: 'You slept well' });
			await expect.element(page.getByText('You slept well')).toBeVisible();
			return stream;
		}

		it('opens the saved chat once it is complete', async () => {
			const stream = await ask();
			stream.push({ type: 'text-end', id: 'x' });
			stream.push({ type: 'finish' });
			stream.end();
			await expect.poll(() => mocks.goto.mock.calls.length).toBe(1);
		});

		it('stays on the page when stopped, and New chat empties it', async () => {
			await ask();
			await page.getByRole('button', { name: 'Stop' }).click();
			await expect.element(page.getByRole('button', { name: 'Send' })).toBeInTheDocument();
			await expect.element(page.getByText('You slept well')).toBeVisible();
			expect(mocks.goto).not.toHaveBeenCalled();

			const link = page.getByRole('link', { name: 'New chat' });
			link.element().addEventListener('click', (event) => event.preventDefault());
			await link.click();
			await expect.element(page.getByText('You slept well')).not.toBeInTheDocument();
			await expect
				.element(page.getByText('Ask a question or start with one of these:'))
				.toBeVisible();
		});

		it('stays on the page with the error when it fails', async () => {
			const stream = await ask();
			stream.fail();
			await expect.element(page.getByRole('alert')).toBeVisible();
			await expect.element(page.getByText('You slept well')).toBeVisible();
			expect(mocks.goto).not.toHaveBeenCalled();
		});
	});

	it('shows a placeholder, not an error, until it knows whether AI is available', async () => {
		mocks.status = undefined;
		render(AiChatView);
		await expect.poll(() => document.querySelector('[aria-busy="true"]')).not.toBeNull();
		await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
	});

	it.each([
		['turned off', { configured: true, enabled: false }, undefined],
		['unreachable', undefined, new Error('Failed to fetch')]
	])('says AI is unavailable when it is %s', async (_, status, statusError) => {
		mocks.status = status;
		mocks.statusError = statusError;
		render(AiChatView);
		await expect.element(page.getByText('AI is unavailable right now. Try again.')).toBeVisible();
	});

	it('says so when a chat cannot be opened', async () => {
		mocks.loadError = new Error('Not found');
		render(AiChatView, { chatId: CHAT });
		await expect
			.element(page.getByText('This chat could not be opened. It may have been deleted.'))
			.toBeVisible();
		await expect.element(page.getByRole('textbox')).not.toBeInTheDocument();
	});

	it('asks before deleting a chat', async () => {
		render(AiChatView, { chatId: CHAT });
		const trash = page.getByRole('button', { name: 'Delete chat' });
		await trash.click();
		const dialog = page.getByRole('alertdialog');
		await expect
			.element(dialog.getByRole('heading', { name: 'Delete “Leg day and sleep”?' }))
			.toBeVisible();
		await dialog.getByRole('button', { name: 'Cancel' }).click();
		await expect.element(dialog).not.toBeInTheDocument();
		expect(mocks.remove).not.toHaveBeenCalled();

		await trash.click();
		await dialog.getByRole('button', { name: 'Delete chat' }).click();
		expect(mocks.remove).toHaveBeenCalledWith(CHAT);
		await expect.element(dialog).not.toBeInTheDocument();
	});

	it('shows bold and lists instead of their markers, and names each source once', async () => {
		mocks.messages = [
			{
				id: 'a',
				role: 'assistant',
				parts: [
					{ type: 'text', text: '\n\n' },
					{ type: 'tool-trainingSummary', toolCallId: '1', state: 'output-available' },
					{ type: 'tool-trainingSummary', toolCallId: '2', state: 'output-available' },
					{ type: 'text', text: 'You lifted **9,013 kg**.\n\n- Six workouts\n- One rest week' }
				]
			}
		];
		render(AiChatView, { chatId: CHAT });
		await expect.element(page.getByText('9,013 kg', { exact: true })).toBeVisible();
		await expect.element(page.getByText('**', { exact: false })).not.toBeInTheDocument();
		expect(page.getByRole('listitem').elements()).toHaveLength(2);
		expect(page.getByText('Looked at: training').elements()).toHaveLength(1);
	});

	it('names the data it looked at in the chosen language', async () => {
		setLocale('es', { reload: false });
		render(AiChatView, { chatId: CHAT });
		await expect.element(page.getByText('Consultó: comparación del sueño')).toBeInTheDocument();
	});

	it('keeps a growing answer in view until the reader scrolls up', async () => {
		mocks.messages = [1, 2, 3, 4, 5, 6].flatMap(answer);
		const stream = stubStream();
		render(AiChatView, { chatId: CHAT });
		await expect.poll(fromEnd).toBeLessThan(5);

		window.scrollTo({ top: 0 });
		await page.getByRole('textbox').fill('And this week?');
		await page.getByRole('button', { name: 'Send' }).click();
		await expect.element(page.getByText('And this week?')).toBeInTheDocument();
		await expect.poll(fromEnd).toBeLessThan(5);

		const grow = (text: string) =>
			stream.push({ type: 'text-delta', id: 'x', delta: text.repeat(60) });
		stream.push({ type: 'start', messageId: 'new' });
		stream.push({ type: 'text-start', id: 'x' });
		grow('Sleep held steady. ');
		await expect.element(page.getByText('Sleep held steady.', { exact: false })).toBeVisible();
		await expect.poll(fromEnd).toBeLessThan(5);

		window.scrollTo({ top: 0 });
		await new Promise((resolve) => setTimeout(resolve, 100));
		grow('Training rose. ');
		await expect.element(page.getByText('Training rose.', { exact: false })).toBeInTheDocument();
		expect(window.scrollY).toBe(0);
	});
});
