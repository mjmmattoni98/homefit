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
const mocks = vi.hoisted(() => ({ remove: vi.fn(), messages: [] as unknown[] }));

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('#lib/remote/ai.remote.js', () => ({
	getAiStatus: () => ({
		current: { configured: true, enabled: true, remaining: 4, limit: 50 },
		ready: true
	}),
	listChats: () => ({
		current: [{ id: CHAT, title: 'Leg day and sleep', updatedAt: new Date('2026-12-20') }],
		ready: true,
		refresh: vi.fn()
	}),
	getChat: () => ({ current: { messages: mocks.messages }, ready: true }),
	deleteChat: (id: string) => {
		const result = Promise.resolve(mocks.remove(id));
		return Object.assign(result, { updates: () => result });
	}
}));

const fromEnd = () =>
	document.documentElement.scrollHeight - window.innerHeight - Math.round(window.scrollY);

describe('AI chat', () => {
	beforeEach(async () => {
		mocks.remove.mockReset();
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
		let push: (event: object) => void = () => {};
		vi.stubGlobal('fetch', async () => {
			const encoder = new TextEncoder();
			const body = new ReadableStream({
				start(controller) {
					push = (event) =>
						controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
				}
			});
			return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
		});
		render(AiChatView, { chatId: CHAT });
		await expect.poll(fromEnd).toBeLessThan(5);

		window.scrollTo({ top: 0 });
		await page.getByRole('textbox').fill('And this week?');
		await page.getByRole('button', { name: 'Send' }).click();
		await expect.element(page.getByText('And this week?')).toBeInTheDocument();
		await expect.poll(fromEnd).toBeLessThan(5);

		const grow = (text: string) => push({ type: 'text-delta', id: 'x', delta: text.repeat(60) });
		push({ type: 'start', messageId: 'new' });
		push({ type: 'text-start', id: 'x' });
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
