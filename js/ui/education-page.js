import { COURSES_SHOWN, EDUCATION_RULES } from '../config.js';
import { coursesLeft, rankCourses, timeFactor } from '../core/education.js';
import { loadSettings, saveSettings } from '../data/settings.js';
import { date, fill, h, how, number, select, shortMoney } from './dom.js';

const DAY = 86400;
const GOALS = {
  money: ['Ways to make money', 'Courses that unlock something you can earn from. Torn gives them no dollar value, so the soonest is first.'],
  stats: ['Working stats, for better-paid jobs', 'The most working stats for each day of study, counting any earlier courses you need.'],
  company: ['Running your own company', 'These only help a company you own, so skip them if you work for someone else.'],
  battle: ['Battle and training', 'Soonest first.'],
  other: ['Everything else', 'Soonest first.'],
};

export async function educationPage(page, { catalogue, client, isCurrent }) {
  const output = h('div', {}, h('p', { className: 'muted', role: 'status' }, 'Loading courses…'));
  page.append(h('h1', {}, 'Education'), h('p', { className: 'muted' }, 'Which course to take next, and how long it takes to get there.'), output);
  const now = Date.now() / 1000;
  let categories;
  let mine;
  let courses;
  let factor;
  try {
    // The time savings are extra: without them the full length is still useful.
    const [listed, user, merits, levels, stocks] = await Promise.all([
      catalogue.getEducation(), client.request('/user/education').then((body) => body.education),
      catalogue.getMerits().catch(() => []), client.request('/user/merits').then((body) => body.merits.upgrades).catch(() => []), catalogue.getStocks().catch(() => []),
    ]);
    [categories, mine] = [listed, user];
    const merit = merits.find((entry) => /education/i.test(`${entry.name} ${entry.description}`));
    const wsu = stocks.find((stock) => stock.acronym === 'WSU');
    factor = timeFactor({
      meritLevel: levels.find((entry) => entry.id === merit?.id)?.level ?? 0,
      ownsWsu: Boolean(wsu) && (loadSettings().shares[wsu.id] ?? 0) >= wsu.requirement, rules: EDUCATION_RULES,
    });
    courses = coursesLeft({ categories, complete: mine.complete, current: mine.current?.id ?? null, factor });
  } catch (error) {
    if (isCurrent()) fill(output, h('p', { className: 'bad', role: 'status' }, error.message));
    return;
  }
  if (!isCurrent()) return;
  const current = mine.current && categories.flatMap((category) => category.courses).find((course) => course.id === mine.current.id);
  const start = Math.max(now, mine.current?.until ?? 0);
  const length = (days) => (days === null ? 'Unknown length' : `${number(Math.ceil(days))} day${Math.ceil(days) === 1 ? '' : 's'}`);
  let shown = COURSES_SHOWN;

  function card(course, goal) {
    const steps = course.path.length;
    return h('details', { className: 'award' },
      h('summary', {}, h('span', { className: 'award-name' }, course.name), h('strong', {}, goal === 'stats' ? `${number(course.statsPerDay)} a day` : length(course.days)),
        h('span', { className: 'muted small award-task' }, course.effect ?? 'Working stats only')),
      h('p', { className: 'small' }, `${length(course.days)} of study${course.days === null ? '' : `, done by ${date(Math.floor((start + course.days * DAY) / DAY))} if you start ${current ? 'after this course' : 'now'}`}. Costs ${shortMoney(course.cost)} and adds ${number(course.stats)} working stats${steps > 1 ? ' in all' : ''}.`),
      steps > 1 ? [h('p', { className: 'small' }, `${steps} courses, in this order:`), h('ol', { className: 'small' }, course.path.map((step) => h('li', {}, step.name)))]
        : h('p', { className: 'small' }, 'You can start this one next.'));
  }

  function draw() {
    const { courseGoal } = loadSettings();
    const options = Object.keys(GOALS).filter((kind) => rankCourses(courses, kind).length);
    const goal = options.includes(courseGoal) ? courseGoal : options[0];
    const studying = h('p', {}, current ? [h('strong', {}, `Studying ${current.name}. `), `Finishes ${date(Math.floor(mine.current.until / DAY))}.`] : h('strong', { className: 'warn' }, courses.length ? 'You are not studying anything right now.' : 'You have finished every course.'));
    if (!goal) { fill(output, h('section', { className: 'panel' }, studying)); return; }
    const rows = rankCourses(courses, goal);
    const [title, note] = GOALS[goal];
    fill(output, h('section', { className: 'panel' }, studying,
      h('p', {}, `${number(mine.complete.length)} courses done, ${number(courses.length)} left.`),
      h('div', { className: 'controls' }, select('What do you want from it?', options.map((kind) => [kind, GOALS[kind][0]]), goal, (value) => {
        saveSettings({ ...loadSettings(), courseGoal: value });
        shown = COURSES_SHOWN;
        draw();
      })),
      h('h2', {}, title), h('p', { className: 'muted small' }, note),
      rows.slice(0, shown).map((course) => card(course, goal)),
      rows.length > shown && h('button', { type: 'button', className: 'link more', onclick: () => { shown += COURSES_SHOWN; draw(); } }, `Show ${number(Math.min(COURSES_SHOWN, rows.length - shown))} more`),
      how('education', `Courses come live from Torn. Times include every earlier course you need${factor < 1 ? `, less ${Math.round((1 - factor) * 100)}% for your Education Length merits and any WSU block` : ''}. A teaching job can shorten them further, which is not counted. When checked on 2 January 2027, no course added bank interest or travel perks, so none has a clear cash return. Only one runs at a time, so an idle day is lost.`)));
  }
  draw();
}
