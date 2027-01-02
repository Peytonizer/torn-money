// Which course to take next. Torn gives each course's effect as a sentence and no dollar value, so courses are
// sorted by the kind of thing they do, and only working stats can be compared as numbers.

const DAY = 86400;
// Wording seen in Torn's course list, 2 January 2027. The first match wins.
const KINDS = [
  ['other', /crimes 1\.0/i], // from the crime system Torn has replaced
  ['company', /your company/i],
  ['battle', /damage|accuracy|critical|passive bonus to (?:strength|speed|defense|dexterity)|gym|stealth|ammo|opponent|battle|weapon|needle|medical item/i],
  ['money', /museum|points|buying properties|ability to find|hunting|crime|scamming|bootlegging|hacking|virus|\brig\b|shop|interest|travel|awareness/i],
];

/** 'money', 'company', 'battle', 'other', or 'stats' if it only adds working stats. */
export function courseKind(effect) {
  if (!effect) return 'stats';
  return KINDS.find(([, pattern]) => pattern.test(effect))?.[0] ?? 'other';
}

/** How much of a course's listed time it takes. Reductions are added together, not multiplied. */
export const timeFactor = ({ meritLevel, ownsWsu, rules }) => Math.max(0, 1 - rules.meritStep * meritLevel - (ownsWsu ? rules.wsu : 0));

/**
 * Every course still to do, with the whole path to it: itself after any earlier courses it needs.
 * categories: Torn's education list. complete: ids done. current: id being taken, so already paid for and under way.
 * days is null if any length in the path cannot be trusted.
 */
export function coursesLeft({ categories, complete, current = null, factor }) {
  const all = new Map(categories.flatMap((category) => category.courses.map((course) => [course.id, { ...course, category: category.name }])));
  const done = new Set(complete);
  if (current !== null) done.add(current);
  const pathTo = (id, seen = new Set()) => {
    const course = all.get(id);
    if (!course || done.has(id) || seen.has(id)) return [];
    seen.add(id);
    return [...course.prerequisites.courses.flatMap((before) => pathTo(before, seen)), course];
  };
  const days = (course) => (course.duration >= DAY ? (course.duration / DAY) * factor : null); // anything shorter is not in seconds
  const stats = (course) => Object.values(course.rewards.working_stats ?? {}).reduce((sum, value) => sum + (value ?? 0), 0);
  const total = (values) => (values.includes(null) ? null : values.reduce((sum, value) => sum + value, 0));
  return [...all.values()].filter((course) => !done.has(course.id)).map((course) => {
    const path = pathTo(course.id);
    const length = total(path.map(days));
    const gained = total(path.map(stats));
    return {
      id: course.id, name: course.name, category: course.category, effect: course.rewards.effect || null, kind: courseKind(course.rewards.effect),
      path, days: length, cost: total(path.map((step) => step.prerequisites.cost)), stats: gained, statsPerDay: length ? gained / length : null,
    };
  });
}

/** Courses of one kind, soonest first. For working stats, the most gained per day first. */
export const rankCourses = (courses, kind) => (kind === 'stats'
  ? courses.filter((course) => course.statsPerDay > 0).sort((a, b) => b.statsPerDay - a.statsPerDay)
  : courses.filter((course) => course.kind === kind).sort((a, b) => (a.days ?? Infinity) - (b.days ?? Infinity)));
