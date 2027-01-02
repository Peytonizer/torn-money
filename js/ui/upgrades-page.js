import { torn } from '../api/torn.js';
import { CRUISE_ITEMS, FLY_METHODS, SUITCASES, TRAVEL_BOOK_ITEMS, TRAVEL_BOOK_TIME } from '../config.js';
import { bestPerHour, judgeUpgrade } from '../core/upgrades.js';
import { loadSettings, saveSettings } from '../data/settings.js';
import { fill, h, how, number, select, shortMoney, table } from './dom.js';
import { loadSpare } from './flip-finder.js';
import { currentTrips, refreshTraveller } from './trips.js';

const BOOK_DAYS = 31;

/** Torn words an enhancer as a sentence, so a suitcase is only recognised when it plainly is one. */
function ownedSuitcase(perks) {
  const text = (perks?.enhancer ?? []).find((line) => /travel|suitcase/i.test(line) && /\b[123]\b/.test(line));
  const size = Number(text?.match(/\b([123])\b/)?.[1] ?? 0);
  return Object.keys(SUITCASES).find((key) => SUITCASES[key][1] === size && size > 0) ?? null;
}

export async function upgradesPage(page, { items, catalogue, isCurrent }) {
  const output = h('div', {}, h('p', { className: 'muted', role: 'status' }, 'Working out your best trips…'));
  page.append(h('h1', {}, 'Travel upgrades'), h('p', { className: 'muted' }, 'What carrying more, or flying faster, would earn you.'), output);
  const fail = (error) => { if (isCurrent()) fill(output, h('p', { className: 'bad', role: 'status' }, error.message)); };

  let stocks;
  let apr;
  let found = null;
  try {
    const perks = torn.request('/user/perks').then((body) => body.perks).catch(() => null); // only saves a tap
    await refreshTraveller();
    const [listed, spare] = await Promise.all([catalogue.getStocks(), loadSpare({ items, catalogue })]);
    stocks = listed;
    apr = spare.hurdleApr;
    found = ownedSuitcase(await perks);
  } catch (error) { fail(error); return; }

  const change = (changes) => { saveSettings({ ...loadSettings(), ...changes }); draw().catch(fail); };
  const price = (name) => items.find((item) => item.name === name)?.marketPrice || null;
  let drawing = 0;

  async function draw() {
    const mine = ++drawing;
    const settings = loadSettings();
    const { travel, flyHours: hours } = settings;
    const suitcase = settings.suitcase ?? found;
    const { capacity } = travel;
    const perHour = async (changes, options) => bestPerHour(await currentTrips(items, new Map(), null, { travel: changes, ...options }));
    const more = (count) => perHour({ capacity: capacity + count });
    // The base limit changes with the flight type; perks on top of it do not.
    const by = (method, options) => perHour({ method, capacity: capacity + FLY_METHODS[method].capacity - FLY_METHODS[travel.method].capacity }, options);
    const before = await perHour({});
    const judge = (after, costs) => judgeUpgrade({ before, after, hours, ...costs });
    const rows = [];
    const add = (name, note, after, costs = {}) => rows.push({ name, note, ...costs, ...judge(after, costs) });

    for (const [label, size, item] of Object.values(SUITCASES)) {
      const extra = size - (SUITCASES[suitcase]?.[1] ?? 0);
      const cost = item && price(item);
      if (suitcase && extra > 0 && cost) add(`${label} suitcase`, `Carry ${extra} more`, await more(extra), { cost });
    }
    add('Book: Smuggling For Beginners', `Carry ${TRAVEL_BOOK_ITEMS} more for ${BOOK_DAYS} days`, await more(TRAVEL_BOOK_ITEMS), { days: BOOK_DAYS });
    if (!travel.book) add('Book: Mailing Yourself Abroad', `${Math.round((1 - TRAVEL_BOOK_TIME) * 100)}% faster for ${BOOK_DAYS} days`, await perHour({ book: true }), { days: BOOK_DAYS });
    if (travel.method === 'Standard') add('Airstrip', 'On a private island with a pilot. Worth renting for less than it adds a day', await by('Airstrip'));
    if (travel.method !== 'Private') {
      const wlt = stocks.find((stock) => stock.acronym === 'WLT');
      const invested = wlt && Math.max(0, wlt.requirement - (settings.shares[wlt.id] ?? 0)) * wlt.price;
      if (invested > 0) add('Private jet (WLT shares)', `${number(wlt.requirement)} shares, which you keep. Counts what that money would earn elsewhere`, await by('Private'), { invested, apr });
    }
    if (travel.method !== 'Business') {
      add('Business class tickets', `One ticket a trip${price('Business Class Ticket') ? `, about ${shortMoney(price('Business Class Ticket'))} each` : ''}, already taken off`, await by('Business'));
      add('Job at a 10-star Lingerie Store', 'Free business class', await by('Business', { freeTicket: true }));
    }
    add('Job at a 10-star Cruise Line', `Carry ${CRUISE_ITEMS} more`, await more(CRUISE_ITEMS));
    const slot = (await more(1)) - before;
    if (!isCurrent() || mine !== drawing) return;

    const input = h('input', { type: 'number', min: 0.5, max: 24, step: 0.5, value: hours });
    input.addEventListener('change', () => { if (input.value && input.reportValidity()) change({ flyHours: Number(input.value) }); });
    const buys = rows.filter((row) => row.payback !== null).sort((a, b) => a.payback - b.payback);
    const verdict = (row) => {
      if (row.perDay <= 0) return h('span', { className: 'muted' }, row.invested ? 'The money earns more elsewhere' : 'No gain');
      if (row.payback !== null) return h('strong', {}, `${number(Math.ceil(row.payback))} days`);
      return row.days ? `${shortMoney(row.perDay * row.days)} over the book’s ${row.days} days` : 'Nothing to pay back';
    };
    fill(output,
      h('section', { className: 'panel' },
        h('div', { className: 'controls' },
          h('label', { className: 'field' }, 'Hours a day in the air', input),
          select('Your suitcase', [['', 'Choose one'], ...Object.entries(SUITCASES).map(([key, [label]]) => [key, label])], suitcase ?? '', (value) => change({ suitcase: value || null }))),
        before > 0 ? [
          h('p', {}, h('strong', {}, `Each extra item you can carry adds about ${shortMoney(slot)} an hour of flying. `), `You carry ${number(capacity)} now, and your best trip makes about ${shortMoney(before)} an hour.`),
          slot < 1 && h('p', { className: 'warn' }, 'More room is no help right now. You may not have the cash to fill it, or the shelves may be low.'),
          !suitcase && h('p', {}, 'Choose your suitcase above to see whether a bigger one is worth it.'),
          suitcase === 'large' && h('p', {}, 'You already have the biggest suitcase.'),
          buys.length > 0 && h('p', {}, h('strong', { className: 'good' }, `Best buy: ${buys[0].name}. `), `It would pay for itself in about ${number(Math.ceil(buys[0].payback))} days.`),
          table([
            { label: 'Upgrade', cell: (row) => row.name },
            { label: 'What it does', cell: (row) => row.note },
            { label: 'Costs', num: true, cell: (row) => (row.cost ? shortMoney(row.cost) : row.invested ? `${shortMoney(row.invested)} tied up` : row.days ? 'Cannot be bought' : '–') },
            { label: 'Adds a day', num: true, cell: (row) => h('strong', { className: row.perDay > 0 ? 'good' : row.perDay < 0 ? 'bad' : '' }, shortMoney(row.perDay)) },
            { label: 'Pays back in', num: true, cell: verdict },
          ], rows.sort((a, b) => b.perDay - a.perDay), undefined, { cards: true })]
          : h('p', {}, 'No trip makes money right now, so there is nothing to compare. Look again when the shelves refill.'),
        how('upgrades', 'This compares your best trip an hour with and without each upgrade, using today’s shelves, average prices and your cash, so it will move from day to day. It assumes the same hours in the air, and that you can sell what you bring back. Faster flights mean more trips, so you also have to be around to start them. Books cannot be bought from players: they come from missions, subscriber rewards and city finds. Job figures are for travel only, so you can enter them on ', h('a', { href: '#/progress/jobs' }, 'Jobs'), ' as your value for the perks. Your faction’s Excursion upgrades add one item a level, up to ten. What each upgrade does comes from the ', h('a', { href: 'https://www.torntravel.com/handbook/capacity', rel: 'noopener' }, 'Torn Travel Handbook'), '.')));
  }
  await draw().catch(fail);
}
