import { expect, it } from 'vitest';
import { cleanHeadline } from './headline.ts';

it.each([
	['  Art Club -\n back  next week ', 'Art Club - back next week'],
	['<b>Sport</b> &amp; music\u0000 day', 'Sport & music day'],
	['Bake sale �� https://example.com/x?y=1', 'Bake sale'],
	['Zoë & Māori club', 'Zoë & Māori club']
])('tidies %j', (from, to) => expect(cleanHeadline(from)).toBe(to));

it.each([
	undefined,
	null,
	42,
	'',
	'  ',
	'???',
	'- 12 -',
	'null',
	'Test',
	'<p></p>',
	'aGVsbG8'.repeat(8)
])('refuses %j', (junk) => expect(cleanHeadline(junk)).toBeNull());

it('cuts a long one at a word and marks it', () => {
	const cut = cleanHeadline('Sign up now '.repeat(20))!;
	expect(cut.length).toBeLessThanOrEqual(80);
	expect(cut).toMatch(/(?:Sign|up|now)…$/);
});
