import { quoteCards, quoteForTime } from '#lib/server/tools/clock-quotes.ts';
import { getWeather } from '#lib/server/tools/weather.ts';
import { logErr } from '#lib/server/log.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	const now = new Date();
	const weather = await getWeather().catch((err) => {
		logErr('clock', 'weather lookup failed:', err);
		return null;
	});
	const quote = quoteForTime(now);
	// Only this quote's book and author go to the page, not the 2 MB of companions.
	return { quote, cards: quote ? quoteCards(quote) : null, weather };
};
