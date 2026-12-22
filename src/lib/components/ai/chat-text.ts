/** A run of text, bold or not. */
export interface TextRun {
	text: string;
	bold: boolean;
}

export type TextBlock =
	{ kind: 'paragraph'; runs: TextRun[] } | { kind: 'list'; items: TextRun[][] };

function parseRuns(text: string): TextRun[] {
	return text
		.split(/(\*\*[^*]+\*\*)/)
		.filter((part) => part !== '')
		.map((part) =>
			part.startsWith('**') && part.endsWith('**') && part.length > 4
				? { text: part.slice(2, -2), bold: true }
				: { text: part, bold: false }
		);
}

/**
 * The little formatting chat answers use: paragraphs, "- " lists and **bold**. Everything else
 * stays plain text, so nothing a model writes is ever treated as HTML.
 */
export function parseChatText(text: string): TextBlock[] {
	const blocks: TextBlock[] = [];
	let paragraph: string[] = [];
	const flush = () => {
		if (paragraph.length > 0) {
			blocks.push({ kind: 'paragraph', runs: parseRuns(paragraph.join('\n')) });
		}
		paragraph = [];
	};
	for (const raw of text.split('\n')) {
		const line = raw.trim().replace(/^#{1,6}\s+/, '');
		const item = /^[-*•]\s+(.*)$/.exec(line);
		if (item) {
			flush();
			const last = blocks.at(-1);
			if (last?.kind === 'list') last.items.push(parseRuns(item[1]));
			else blocks.push({ kind: 'list', items: [parseRuns(item[1])] });
		} else if (line === '') flush();
		else paragraph.push(line);
	}
	flush();
	return blocks;
}
