import { describe, expect, it } from 'vitest';
import { parseChatText } from './chat-text';

describe('parseChatText', () => {
	it('separates paragraphs, lists and bold', () => {
		expect(parseChatText('\n\nYou met **2 of 15** days.\n\n- One\n- **Two**\n\nDone')).toEqual([
			{
				kind: 'paragraph',
				runs: [
					{ text: 'You met ', bold: false },
					{ text: '2 of 15', bold: true },
					{ text: ' days.', bold: false }
				]
			},
			{ kind: 'list', items: [[{ text: 'One', bold: false }], [{ text: 'Two', bold: true }]] },
			{ kind: 'paragraph', runs: [{ text: 'Done', bold: false }] }
		]);
	});

	it('keeps an unfinished bold marker, HTML and blank text harmless', () => {
		expect(parseChatText('Up **9,0')).toEqual([
			{ kind: 'paragraph', runs: [{ text: 'Up **9,0', bold: false }] }
		]);
		expect(parseChatText('<b>x</b>')).toEqual([
			{ kind: 'paragraph', runs: [{ text: '<b>x</b>', bold: false }] }
		]);
		expect(parseChatText(' \n\n ')).toEqual([]);
	});
});
