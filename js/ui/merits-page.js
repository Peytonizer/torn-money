import { AWARD_LISTS, REFILL_POINTS } from '../config.js';
import { awardCost } from '../core/award-effort.js';
import { describeAwards, rankAwards } from '../core/awards.js';
import { toDay } from '../core/series.js';
import { loadPace } from '../data/award-pace.js';
import { loadAwards } from '../data/awards.js';
import { loadKey, loadSettings, saveSettings } from '../data/settings.js';
import { date, fill, h, how, number, select, shortMoney } from './dom.js';

const REUSE_MS = 15 * 60_000;
let recent = null; // {key, at, found}, kept so moving between pages does not ask again
let chosen = 'all';
const BEST = 3; // from each list on the overview
const PAGE = 10;
let list = 'best';
let shown = PAGE;

const titled = (text) => text[0].toUpperCase() + text.slice(1);
// Rounded down, so nothing unfinished reads as 100%.
const share = (award) => (award.done === null ? 'Not tracked' : `${Math.min(99, Math.floor(award.done * 100))}%`);

export async function meritsPage(page, { items, catalogue, client, reload, isCurrent }) {
  const today = toDay(Date.now() / 1000);
  const status = h('p', { className: 'status', role: 'status' }, 'Loading your awards…');
  const output = h('div');
  page.append(h('h1', {}, 'Merits'),
    h('p', { className: 'muted' }, 'Honours and medals you have not earned yet. Tap one for details.'),
    status, output);

  let found;
  let advice;
  try {
    advice = await (await fetch('data/merit-guides.json')).json();
    if (!recent || recent.key !== loadKey() || Date.now() - recent.at > REUSE_MS) {
      const key = loadKey();
      const loaded = await loadAwards(client, (done, total) => { status.textContent = `Loading your awards: ${done} of ${total} categories.`; });
      status.textContent = 'Working out your pace…';
      const [pace, pointPrice] = await Promise.all([
        loadPace({ client, awards: loaded.awards, today }).catch((error) => { loaded.failed.push('your pace'); loaded.problems.push(error.message); return new Map(); }),
        catalogue.getPointPrice().catch(() => null),
      ]);
      Object.assign(loaded, { pace, pointPrice });
      recent = { key, at: loaded.failed.length ? 0 : Date.now(), found: loaded };
    }
    ({ found } = recent);
  } catch (error) {
    if (!isCurrent()) return;
    status.className = 'status bad';
    status.textContent = `${error.message} This page needs a Minimal key or higher, or a custom key with the user selections honors, medals, merits and personalstats.`;
    return;
  }
  if (!isCurrent()) return;
  status.textContent = '';

  const locked = describeAwards({ awards: found.awards, catalogue: found.catalogue, advice, today,
    effort: (award) => ({ days: found.pace.get(award.key) ?? null, ...awardCost(award, { items, pointPrice: found.pointPrice, refillPoints: REFILL_POINTS }) }) });
  const categories = [...new Set(locked.map((award) => award.category))].sort();
  if (chosen !== 'all' && !categories.includes(chosen)) chosen = 'all';

  function setHidden(key, hide) {
    const settings = loadSettings();
    const others = settings.hiddenAwards.filter((other) => other !== key);
    saveSettings({ ...settings, hiddenAwards: hide ? [...others, key] : others });
    draw();
  }

  const progress = (row) => (row.progress ? `${number(row.progress.current)} of ${number(row.progress.target)}` : 'Not tracked');
  const pace = (row) => (row.days === null ? 'no estimate' : row.days > 1095 ? 'over three years' : `${number(row.days)} day${row.days === 1 ? '' : 's'}`);
  const holders = (row) => (row.holders === null ? 'an unknown number of' : number(row.holders));

  // In the order to consider them. `stat` is the one figure that puts an award in its list.
  const LISTS = {
    dated: { title: 'On a set day', note: 'Days are in Torn time. Put these in your calendar, because a missed one is a year’s wait.', stat: (row) => (row.day === today ? 'Today' : date(row.day)) },
    fast: { title: 'Soonest at your pace', note: `Would finish within ${AWARD_LISTS.fastDays} days if you keep going as you have for the last 60.`, stat: pace },
    buy: { title: 'Ones you can buy', note: 'Cheapest first, at Torn’s average prices. Cooldowns and daily limits mean these still take time, and drugs have side effects.', stat: (row) => shortMoney(row.cost) },
    close: { title: 'Nearly there', note: `At least ${AWARD_LISTS.closeFrom * 100}% done. The last stretch of a big target can still be slow.`, stat: share },
    easy: { title: 'Easy, say players', note: 'Called easy by player guides, with the most recommended first. We checked five.', stat: (row) => `${number(row.guides.length)} guide${row.guides.length === 1 ? '' : 's'}` },
    common: { title: 'What most players have', note: 'Many players have these, which suggests they are achievable, but some only come with time. Competition awards are left out.', stat: (row) => `${holders(row)} players` },
    rest: { title: 'Everything else', note: '“Old crimes” awards come from the crime system Torn has replaced. Check in the game whether you can still earn them.', stat: share },
    hidden: { title: 'Hidden', note: 'Ones you chose not to chase.', stat: share },
  };

  /** One award: its name, its figure and what to do. Tapping it shows the rest. */
  function card(row, stat) {
    const hidden = loadSettings().hiddenAwards.includes(row.key);
    return h('details', { className: 'award' },
      h('summary', {}, h('span', { className: 'award-name' }, row.name), h('strong', {}, stat(row)),
        h('span', { className: 'muted small award-task' }, row.description),
        row.done !== null && h('progress', { max: 1, value: row.done, 'aria-label': `${share(row)} done` })),
      row.tip && h('p', { className: 'small' }, row.tip),
      row.how && h('p', { className: 'small' }, `Finish it for about ${shortMoney(row.cost)}: ${row.how}`),
      h('p', { className: 'muted small' }, `${titled(row.category)} ${row.kind === 'honor' ? 'honour' : 'medal'}${row.oldCrimes ? ', old crimes' : ''}. Progress: ${progress(row)}. At your pace: ${pace(row)}. Held by ${holders(row)} players.`),
      h('button', { type: 'button', 'aria-label': `${hidden ? 'Show' : 'Hide'} ${row.name}`, onclick: () => setHidden(row.key, !hidden) }, hidden ? 'Show again' : 'Hide this'));
  }

  function panel(name, rows, most) {
    const { title, note, stat } = LISTS[name];
    const left = rows.length - most;
    return h('section', { className: 'panel' }, h('h2', {}, title), h('p', { className: 'muted small' }, note),
      rows.slice(0, most).map((row) => card(row, stat)),
      left > 0 && h('button', { type: 'button', className: 'link more', onclick: () => {
        if (list === name) shown += PAGE;
        else { list = name; shown = PAGE; }
        draw();
        if (shown === PAGE) window.scrollTo(0, 0);
      } }, list === name ? `Show ${number(Math.min(PAGE, left))} more` : `See all ${number(rows.length)}`));
  }

  function draw() {
    const hidden = new Set(loadSettings().hiddenAwards);
    const inCategory = locked.filter((row) => chosen === 'all' || row.category === chosen);
    const lists = { ...rankAwards(inCategory.filter((row) => !hidden.has(row.key)), AWARD_LISTS), hidden: inCategory.filter((row) => hidden.has(row.key)) };
    const names = Object.keys(LISTS).filter((name) => lists[name].length);
    if (list !== 'best' && !names.includes(list)) list = 'best';
    const soon = lists.dated.filter((row) => row.day - today <= AWARD_LISTS.soonDays);
    const best = [['dated', soon], ...['fast', 'buy', 'close', 'easy'].map((name) => [name, lists[name]])].filter(([, rows]) => rows.length);
    fill(output,
      found.failed.length > 0 && h('p', { className: 'warn' }, `Some details could not be loaded: ${found.failed.join(', ')}. ${found.problems.join(' ')}`),
      h('p', {}, h('strong', {}, `${found.merits ? number(found.merits.available) : 'Unknown'} merits to spend. `), `${number(found.awards.length - locked.length)} awards earned, ${number(locked.length)} left. `, h('a', { href: '#/progress/meritspend' }, 'Where to spend merits')),
      h('div', { className: 'controls' },
        select('Show', [['best', 'Best to do next'], ...names.map((name) => [name, `${LISTS[name].title} (${number(lists[name].length)})`])], list, (value) => { list = value; shown = PAGE; draw(); }),
        select('Category', [['all', 'All'], ...categories.map((name) => [name, titled(name)])], chosen, (value) => { chosen = value; shown = PAGE; draw(); }),
        h('button', { type: 'button', onclick: () => { recent = null; reload(); } }, 'Refresh')),
      list !== 'best' ? panel(list, lists[list], shown)
        : best.length ? h('div', { className: 'award-grid' }, best.map(([name, rows]) => panel(name, rows, BEST)))
          : h('p', { className: 'muted' }, 'Nothing stands out here. Pick another list or category.'),
      how('merits', 'Guides checked on 1 January 2027: ',
        ...Object.values(advice.guides).flatMap((guide, i) => [i ? ', ' : '', h('a', { href: guide.url, rel: 'noreferrer' }, guide.title)]),
        '. The two forum threads were only seen in part. Some of this advice is old, so check the award in Torn before you spend money on it. Each award appears once, in the first list that suits it.'));
  }
  draw();
}
