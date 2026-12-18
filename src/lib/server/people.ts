/**
 * Tag calendar events with the family members they belong to.
 *
 * We tokenize the event title on word-boundaries and check every token
 * (case-insensitive) against the alias set in `chota.config.ts > family`.
 * Returns names in family-config order (stable). Empty array = no chip.
 *
 * Examples (with a sample family of Parent1/P1, Parent2/P2, Kid1/K1):
 *   "Lewis Bday for Kid1"   → ["Kid1"]
 *   "Padel P1"              → ["Parent1"]
 *   "P2 & P1 date night"    → ["Parent1", "Parent2"]
 *   "Family BBQ"            → []
 */
import type { FamilyMember } from '#lib/config.ts';

export function parseEventPeople(title: string, family: FamilyMember[] = []): string[] {
	if (!title || family.length === 0) return [];
	const tokens = new Set(
		title
			.toLowerCase()
			.split(/[^a-z0-9]+/)
			.filter(Boolean)
	);
	const matched: string[] = [];
	for (const member of family) {
		if (member.aliases.some((a) => tokens.has(a.toLowerCase()))) {
			matched.push(member.name);
		}
	}
	return matched;
}

/**
 * Resolve the family members a TickTick task is assigned to.
 *
 * In order: TickTick's assignee (`assigneeUsername`, the member's TickTick
 * email) matched against `family[].email`; else tags — a tag matching a
 * family member's alias (case-insensitive); else a name in the title (the
 * same word-boundary match as calendar events). Empty array = unassigned.
 *
 * Names come back in family-config order (stable), like `parseEventPeople`.
 */
export function parseTaskPeople(
	title: string,
	tags: string[] | null = [],
	family: FamilyMember[] = [],
	assigneeEmail?: string | null
): string[] {
	if (family.length === 0) return [];
	const email = assigneeEmail?.toLowerCase();
	const assignee = email && family.find((m) => m.email?.toLowerCase() === email);
	if (assignee) return [assignee.name];
	const tagSet = new Set((tags ?? []).map((t) => t.toLowerCase()));
	const byTag = family
		.filter((m) => m.aliases.some((a) => tagSet.has(a.toLowerCase())))
		.map((m) => m.name);
	return byTag.length ? byTag : parseEventPeople(title, family);
}

/**
 * A title without the names at its start that its tags already show:
 * "Kid1 NSW Squad Training" tagged Kid1 → "NSW Squad Training", and
 * "P1, Kid1, drive to the coast" → "drive to the coast". Stops at the first
 * word that isn't a tagged person's name or alias, and capitalises what's
 * left. Keeps the title whole if nothing would be left.
 */
export function withoutLeadingNames(
	title: string,
	people: string[],
	family: FamilyMember[] = []
): string {
	const tagged = family.filter((m) => people.includes(m.name));
	const aliases = new Set(
		tagged.flatMap((m) => [m.name, ...m.aliases]).map((a) => a.toLowerCase())
	);
	let rest = title.trim();
	for (;;) {
		const m = /^([\p{L}\p{N}]+)(?:\s*(?:,|&|\+|\band\b))?\s+/iu.exec(rest);
		if (!m || !aliases.has(m[1].toLowerCase())) break;
		rest = rest.slice(m[0].length);
	}
	rest = rest.trim();
	if (!rest || rest === title.trim()) return title.trim();
	// It now starts mid-sentence: "lesson" → "Lesson".
	return rest[0].toUpperCase() + rest.slice(1);
}
