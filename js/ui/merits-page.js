import { AWARD_LISTS, REFILL_POINTS } from '../config.js';
import { awardCost } from '../core/award-effort.js';
import { describeAwards, rankAwards } from '../core/awards.js';
import { toDay } from '../core/series.js';
import { loadPace } from '../data/award-pace.js';
import { loadAwards } from '../data/awards.js';
import { loadKey, loadSettings, saveSettings } from '../data/settings.js';
import { date, fill, h, number, select, shortMoney, table } from './dom.js';

const REUSE_MS = 15 * 60_000;
let recent = null; // {key, at, found}, kept so moving between pages does not ask again
let chosen = 'all';
const opened = { rest: false, hidden: false }; // hiding an award redraws the page, which would shut these

const titled = (text) => text[0].toUpperCase() + text.slice(1);
// Rounded down, so nothing unfinished reads as 100%.
const share = (award) => (award.done === null ? 'Not tracked' : `${Math.min(99, Math.floor(award.done * 100))}%`);

export async function meritsPage(page, { items, catalogue, client, reload, isCurrent }) {
  const today = toDay(Date.now() / 1000);
  const status = h('p', { className: 'status', role: 'status' }, 'Loading your awards…');
  const output = h('div');
  page.append(h('h1', {}, 'Merits'),
    h('p', { className: 'muted' }, 'Honours and medals you have not earned yet, starting with the ones you would finish soonest.'),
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

  const award = { label: 'Award', cell: (row) => row.name };
  const task = { label: 'What to do', cell: (row) => h('div', {}, row.description, row.tip && h('div', { className: 'muted small' }, row.tip)) };
  const progress = { label: 'Progress', num: true, cell: (row) => (row.progress ? `${number(row.progress.current)} of ${number(row.progress.target)}` : 'Not tracked') };
  const done = { label: 'Done', num: true, cell: share };
  const holders = { label: 'Players with it', num: true, cell: (row) => (row.holders === null ? 'Unknown' : number(row.holders)) };
  const hide = { label: '', cell: (row) => h('button', { type: 'button', 'aria-label': `Hide ${row.name}`, onclick: () => setHidden(row.key, true) }, 'Hide') };
  const guides = { label: 'Guides', num: true, cell: (row) => number(row.guides.length) };
  const when = { label: 'Next chance', num: true, cell: (row) => (row.day === today ? h('strong', { className: 'good' }, 'Today') : date(row.day)) };
  const pace = { label: 'At your pace', num: true, cell: (row) => (row.days === null ? 'No estimate' : row.days > 1095 ? 'Over three years' : `${number(row.days)} day${row.days === 1 ? '' : 's'}`) };
  const cost = { label: 'Cost to finish', num: true, cell: (row) => h('div', {}, h('strong', {}, shortMoney(row.cost)), h('div', { className: 'muted small' }, row.how)) };
  const kind = { label: 'Type', cell: (row) => `${titled(row.category)} ${row.kind === 'honor' ? 'honour' : 'medal'}${row.oldCrimes ? ', old crimes' : ''}` };

  const folding = (name) => ({ open: opened[name], ontoggle: (event) => { opened[name] = event.target.open; } });
  const section = (title, note, rows, columns, empty) => h('section', { className: 'panel' }, h('h2', {}, title),
    h('p', { className: 'muted small' }, note),
    rows.length ? table([award, task, ...columns, hide], rows, undefined, { cards: true }) : h('p', { className: 'muted' }, empty));

  function draw() {
    const hidden = new Set(loadSettings().hiddenAwards);
    const inCategory = locked.filter((row) => chosen === 'all' || row.category === chosen);
    const lists = rankAwards(inCategory.filter((row) => !hidden.has(row.key)), AWARD_LISTS);
    const put = inCategory.filter((row) => hidden.has(row.key));
    const datedSection = lists.dated.length > 0 && section('On a set day', 'Days are in Torn time. Put these in your calendar, because a missed one is a year’s wait.', lists.dated, [when, holders]);
    const soon = lists.dated[0]?.day - today <= AWARD_LISTS.soonDays;
    fill(output,
      found.failed.length > 0 && h('p', { className: 'warn' }, `Some details could not be loaded: ${found.failed.join(', ')}. ${found.problems.join(' ')}`),
      h('dl', { className: 'facts' }, [
        ['Merits to spend', found.merits?.available], ['Merits used', found.merits?.used],
        ['Awards earned', found.awards.length - locked.length], ['Awards left', locked.length],
      ].map(([label, value]) => h('div', {}, h('dt', {}, label), h('dd', {}, value === undefined ? 'Unknown' : number(value))))),
      h('div', { className: 'controls' },
        select('Category', [['all', 'All'], ...categories.map((name) => [name, titled(name)])], chosen, (value) => { chosen = value; draw(); }),
        h('button', { type: 'button', onclick: () => { recent = null; reload(); } }, 'Refresh')),
      soon && datedSection,
      section('Soonest at your pace', `Would finish within ${AWARD_LISTS.fastDays} days if you keep going as you have for the last 60.`, lists.fast, [pace, progress, holders], 'Nothing is on course to finish that soon.'),
      section('Ones you can buy', 'Cheapest first, at Torn’s average prices. Drugs, drinks and refills have cooldowns or daily limits, so these still take time, and drugs have side effects.', lists.buy, [cost, progress, holders], 'Nothing left that you can simply buy.'),
      section('Nearly there', `At least ${AWARD_LISTS.closeFrom * 100}% done. The last stretch of a big target can still be slow, so check how much is left.`, lists.close, [progress, done, pace, holders], 'Nothing is this close.'),
      section('Easy, say players', 'Awards that player guides call easy, with the most recommended first. “Guides” is how many of the five we checked name it.', lists.easy, [guides, done, pace, holders], 'You have all of these.'),
      !soon && datedSection,
      section('What most players have', 'Many players holding an award suggests it is achievable, but some only come with time. Competition awards are left out.', lists.common, [progress, holders], 'Nothing here.'),
      lists.rest.length > 0 && h('section', { className: 'panel' }, h('h2', {}, 'Everything else'),
        h('p', { className: 'muted small' }, '“Old crimes” awards come from the crime system Torn has replaced. Check in the game whether you can still earn them.'),
        h('details', folding('rest'), h('summary', {}, `Show ${number(lists.rest.length)} more`),
          table([award, task, kind, progress, holders, hide], lists.rest, undefined, { cards: true }))),
      put.length > 0 && h('section', { className: 'panel' }, h('h2', {}, 'Hidden'),
        h('details', folding('hidden'), h('summary', {}, `Show ${number(put.length)} hidden`),
          table([award, task, { label: '', cell: (row) => h('button', { type: 'button', 'aria-label': `Show ${row.name} again`, onclick: () => setHidden(row.key, false) }, 'Show again') }], put, undefined, { cards: true }))),
      h('p', { className: 'muted small' }, 'Guides checked on 1 January 2027: ',
        Object.values(advice.guides).flatMap((guide, i) => [i ? ', ' : '', h('a', { href: guide.url, rel: 'noreferrer' }, guide.title)]),
        '. The two forum threads were only seen in part. Some of this advice is old, so check the award in Torn before you spend money on it.'));
  }
  draw();
}
