import { describe, it, expect } from 'vitest';
import {
	ago,
	sydneyDateShort,
	sydneyDayOfWeek,
	sydneyHHMM,
	sydneyHour,
	sydneyOffset,
	sydneyTimeCompact,
	sydneyTimeOnDay,
	sydneyTimeRange,
	sydneyYMD,
	sydneyYMDOffset,
	ymdAddDays,
	ymdDiffDays
} from './time';

describe('calendar-day arithmetic', () => {
	it('adds days across month, year and leap-day edges', () => {
		expect(ymdAddDays('2026-01-31', 1)).toBe('2026-02-01');
		expect(ymdAddDays('2026-12-31', 1)).toBe('2027-01-01');
		expect(ymdAddDays('2028-03-01', -1)).toBe('2028-02-29');
	});
	it('counts whole days either way', () => {
		expect(ymdDiffDays('2026-10-01', '2026-10-08')).toBe(7);
		expect(ymdDiffDays('2026-10-08', '2026-10-01')).toBe(-7);
	});
	it('gives Sydney tomorrow on the 23-hour spring-forward day', () => {
		// 3 Oct 2026 23:30 AEST; 4 Oct has 23 hours, so +24h of instants lands on 5 Oct.
		const lateNight = new Date('2026-10-03T13:30:00Z');
		expect(sydneyYMD(new Date(lateNight.getTime() + 86_400_000))).toBe('2026-10-05');
		expect(sydneyYMDOffset(1, lateNight)).toBe('2026-10-04');
		expect(sydneyYMDOffset(-1, lateNight)).toBe('2026-10-02');
	});
});

describe('sydneyHHMM', () => {
	it('formats Sydney local time in 24h HH:MM', () => {
		// 9 May 2026 22:00 UTC = 10 May 08:00 Sydney AEST (+10)
		expect(sydneyHHMM(new Date('2026-05-09T22:00:00Z'))).toBe('08:00');
	});

	it('handles AEDT (DST, +11) correctly', () => {
		// 9 Dec 2026 21:00 UTC = 10 Dec 08:00 Sydney AEDT (+11)
		expect(sydneyHHMM(new Date('2026-12-09T21:00:00Z'))).toBe('08:00');
	});
});

describe('sydneyHour', () => {
	it('returns 0-23', () => {
		expect(sydneyHour(new Date('2026-05-09T00:00:00Z'))).toBe(10); // AEST
		expect(sydneyHour(new Date('2026-05-09T22:00:00Z'))).toBe(8);
	});
});

describe('sydneyYMD', () => {
	it('uses Sydney calendar date, not UTC', () => {
		// 9 May 22:00 UTC = 10 May 08:00 Sydney → date is 10
		expect(sydneyYMD(new Date('2026-05-09T22:00:00Z'))).toBe('2026-05-10');
	});
});

describe('sydneyDayOfWeek', () => {
	it('returns short weekday in Sydney local', () => {
		// 9 May 2026 = Saturday
		expect(sydneyDayOfWeek(new Date('2026-05-09T05:00:00Z'))).toBe('Sat');
	});

	it('respects Sydney date boundary', () => {
		// 9 May 14:01 UTC = 10 May 00:01 Sydney → Sunday
		expect(sydneyDayOfWeek(new Date('2026-05-09T14:01:00Z'))).toBe('Sun');
	});
});

describe('sydneyDateShort', () => {
	it('formats with weekday + ordinal day + month', () => {
		expect(sydneyDateShort(new Date('2026-05-09T05:00:00Z'))).toBe('Sat 9th May');
	});

	it.each([
		['2026-05-01T05:00:00Z', '1st'],
		['2026-05-02T05:00:00Z', '2nd'],
		['2026-05-03T05:00:00Z', '3rd'],
		['2026-05-04T05:00:00Z', '4th'],
		['2026-05-11T05:00:00Z', '11th'],
		['2026-05-12T05:00:00Z', '12th'],
		['2026-05-13T05:00:00Z', '13th'],
		['2026-05-21T05:00:00Z', '21st'],
		['2026-05-22T05:00:00Z', '22nd'],
		['2026-05-23T05:00:00Z', '23rd'],
		['2026-05-31T05:00:00Z', '31st']
	])('renders correct ordinal for %s', (iso, expected) => {
		expect(sydneyDateShort(new Date(iso))).toContain(expected);
	});
});

describe('sydneyOffset', () => {
	it('returns +10:00 in AEST (May)', () => {
		expect(sydneyOffset(new Date('2026-05-09T00:00:00Z'))).toBe('+10:00');
	});

	it('returns +11:00 in AEDT (December)', () => {
		expect(sydneyOffset(new Date('2026-12-09T00:00:00Z'))).toBe('+11:00');
	});
});

describe('sydneyTimeCompact', () => {
	it('drops :00 minutes and uses no space', () => {
		// 9 May 06:00 UTC = 9 May 16:00 Sydney = 4pm
		expect(sydneyTimeCompact(new Date('2026-05-09T06:00:00Z'))).toBe('4pm');
	});

	it('keeps minutes when not :00', () => {
		// 9 May 07:30 UTC = 9 May 17:30 Sydney = 5:30pm
		expect(sydneyTimeCompact(new Date('2026-05-09T07:30:00Z'))).toBe('5:30pm');
	});

	it('renders midnight as 12am', () => {
		// 8 May 14:00 UTC = 9 May 00:00 Sydney = 12am
		expect(sydneyTimeCompact(new Date('2026-05-08T14:00:00Z'))).toBe('12am');
	});

	it('renders noon as 12pm', () => {
		// 9 May 02:00 UTC = 9 May 12:00 Sydney = 12pm
		expect(sydneyTimeCompact(new Date('2026-05-09T02:00:00Z'))).toBe('12pm');
	});
});

describe('sydneyTimeRange', () => {
	it('collapses shared pm suffix', () => {
		// 4pm to 5:15pm in Sydney
		const start = new Date('2026-05-09T06:00:00Z');
		const end = new Date('2026-05-09T07:15:00Z');
		expect(sydneyTimeRange(start, end)).toBe('4-5:15pm');
	});

	it('keeps both suffixes when am/pm differ', () => {
		// 11am to 1:30pm in Sydney
		const start = new Date('2026-05-09T01:00:00Z');
		const end = new Date('2026-05-09T03:30:00Z');
		expect(sydneyTimeRange(start, end)).toBe('11am-1:30pm');
	});

	it('returns just the start when end <= start (zero-length event)', () => {
		const t = new Date('2026-05-09T06:00:00Z');
		expect(sydneyTimeRange(t, t)).toBe('4pm');
	});
});

describe('sydneyTimeOnDay', () => {
	it('builds 08:00 Sydney as a UTC Date in AEST', () => {
		const anchor = new Date('2026-05-09T00:00:00Z'); // 9 May 10:00 Sydney
		const target = sydneyTimeOnDay('08:00', anchor);
		// 9 May 08:00 AEST = 8 May 22:00 UTC
		expect(target.toISOString()).toBe('2026-05-08T22:00:00.000Z');
	});

	it('builds 08:00 Sydney as a UTC Date in AEDT (DST)', () => {
		const anchor = new Date('2026-12-09T00:00:00Z'); // 9 Dec 11:00 Sydney
		const target = sydneyTimeOnDay('08:00', anchor);
		// 9 Dec 08:00 AEDT = 8 Dec 21:00 UTC
		expect(target.toISOString()).toBe('2026-12-08T21:00:00.000Z');
	});
});

describe('ago', () => {
	it('says how long since, in the largest whole unit', () => {
		const now = new Date('2026-12-18T12:00:00Z');
		expect(ago(undefined, now)).toBe('—');
		expect(ago(new Date('2026-12-18T11:59:40Z'), now)).toBe('just now');
		expect(ago('2026-12-18T11:56:00Z', now)).toBe('4m ago');
		expect(ago(new Date('2026-12-18T09:00:00Z'), now)).toBe('3h ago');
		expect(ago(new Date('2026-12-16T11:00:00Z'), now)).toBe('2d ago');
	});
});
