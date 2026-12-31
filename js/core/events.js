import { dayFromDate, toDay, yearOf } from './series.js';

/** Western Easter Sunday as a day number (anonymous Gregorian algorithm). */
export function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const date = ((h + l - 7 * m + 114) % 31) + 1;
  return dayFromDate(year, month, date);
}

/** Day number of the nth given weekday of a month. weekday: 0 = Sunday. */
export function nthWeekday(year, month, weekday, n) {
  const first = dayFromDate(year, month, 1);
  const firstWeekday = new Date(first * 86400000).getUTCDay();
  return first + ((weekday - firstWeekday + 7) % 7) + (n - 1) * 7;
}

/** Inclusive {startDay, endDay} for an event in a year. A dated override beats the rule. */
export function eventWindow(event, year) {
  const override = event.overrides?.[year];
  if (override) return { ...override };
  const { rule } = event;
  let startDay;
  if (rule.type === 'fixed') startDay = dayFromDate(year, rule.month, rule.day);
  else if (rule.type === 'easter') startDay = easterSunday(year) + rule.offset;
  else if (rule.type === 'nthWeekday') {
    startDay = nthWeekday(year, rule.month, rule.weekday, rule.n) + (rule.offset ?? 0);
  } else throw new Error(`Unknown event rule: ${rule.type}`);
  return { startDay, endDay: startDay + rule.length - 1 };
}

const plain = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Applies Torn's own calendar, which covers the running year only, over the rules.
 * Events it does not mention keep their rule.
 */
export function applyCalendar(events, activities) {
  return events.map((event) => {
    const match = activities.find((activity) => plain(activity.title).startsWith(plain(event.name)));
    if (!match) return event;
    const startDay = toDay(match.start);
    // An event ending at exactly 00:00 finished the day before.
    const endDay = Math.max(startDay, toDay(match.end - 1));
    return { ...event, overrides: { ...event.overrides, [yearOf(startDay)]: { startDay, endDay } } };
  });
}
