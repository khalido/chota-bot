/**
 * The sanity check on a school headline before it's saved. The TV and the
 * printed sheets both show saved headlines as they are.
 */
import { cut, htmlToText } from '#lib/server/feeds/parse.ts';

/** The longest real one seen is 59 characters (14 Dec 2026). */
const MAX_HEADLINE = 80;
const PLACEHOLDER = /^(?:null|undefined|untitled|test(?:ing)?|\[object object\])$/i;

/**
 * A headline as one clean line, cut at a word with "…" when too long. Null
 * when there's nothing to read: blank, symbols only, a placeholder, or an
 * unbroken run of characters (an id, encoded data).
 */
export function cleanHeadline(raw: unknown): string | null {
	if (typeof raw !== 'string') return null;
	const text = htmlToText(raw)
		.replace(/https?:\/\/\S+/g, ' ')
		.replace(/[\p{Cc}�]+/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	const letters = text.match(/\p{L}/gu)?.length ?? 0;
	if (letters < 3 || PLACEHOLDER.test(text) || /\S{40}/.test(text)) return null;
	return cut(text, MAX_HEADLINE);
}
