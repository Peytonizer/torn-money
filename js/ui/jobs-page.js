import { BANK_RULES, COMPANIES_SHOWN, SALE_FEES } from '../config.js';
import { bankApr, bestTerm } from '../core/allocate.js';
import { jobWorth, rankCompanies } from '../core/jobs.js';
import { loadSettings, saveSettings } from '../data/settings.js';
import { amountInput, fill, h, how, number, select, shortMoney, table } from './dom.js';
import { loadSpare } from './flip-finder.js';

const STARS = Array.from({ length: 10 }, (_, i) => [i + 1, `${i + 1}`]);

export async function jobsPage(page, { items, catalogue, client, isCurrent }) {
  const status = h('p', { className: 'status', role: 'status' }, 'Loading jobs…');
  const output = h('div');
  page.append(h('h1', {}, 'Jobs'), h('p', { className: 'muted' }, 'Is your job worth more than another one?'), status, output);
  let types;
  let job;
  let prices;
  let bank;
  try {
    const [companies, mine, terms, pointPrice] = await Promise.all([
      catalogue.getCompanies(), client.request('/user/job').then((body) => body.job), catalogue.getBankTerms(), catalogue.getPointPrice(), loadSpare({ items, catalogue }),
    ]);
    types = [...companies].sort((a, b) => a.name.localeCompare(b.name));
    job = mine;
    const settings = loadSettings();
    prices = { itemPrices: new Map(items.map((item) => [item.name.toLowerCase(), item.marketPrice])), pointPrice, fee: SALE_FEES[settings.saleVenue].fee };
    const money = settings.cash + (settings.deposit?.payout ?? 0);
    bank = {
      principal: settings.deposit?.principal ?? Math.min(settings.cash, BANK_RULES.depositLimit),
      apr: bankApr(bestTerm(terms.map((term) => ({ ...term, apr: term.baseApr }))).baseApr, settings.merits, false, BANK_RULES),
      spare: Math.max(0, money - BANK_RULES.depositLimit),
    };
  } catch (error) {
    if (!isCurrent()) return;
    status.className = 'status bad';
    status.textContent = error.message;
    return;
  }
  if (!isCurrent()) return;
  status.remove();

  let settings = loadSettings();
  const current = job?.type === 'company' ? types.find((type) => type.id === job.type_id) : null;
  const first = types.find((type) => type !== current) ?? types[0];
  const offer = { typeId: first.id, rating: 10, pay: 0, own: 0, ...settings.offer };
  const pick = () => types.find((type) => type.id === offer.typeId) ?? first;
  const worth = (type, rating, pay, own) => jobWorth({ type, rating, pay, own, prices, bank, rules: BANK_RULES });
  const save = (changes) => {
    settings = { ...loadSettings(), ...changes };
    saveSettings(settings);
    draw();
  };
  const change = (changes) => { Object.assign(offer, changes); save({ offer }); };
  const amount = (label, value, onvalue) => h('label', { className: 'field' }, label, amountInput({ value: value || null, label, placeholder: 'e.g. 1.5m', blank: 0, onvalue }));
  const result = h('div');
  const hiring = h('div');

  const lines = (value) => h('dl', { className: 'facts' },
    h('div', {}, h('dt', {}, 'Pay'), h('dd', {}, shortMoney(value.pay))),
    h('div', {}, h('dt', {}, 'Job points'), h('dd', {}, value.best ? shortMoney(value.points) : 'No cash value')),
    value.room > 0 && h('div', {}, h('dt', {}, 'Bigger bank limit'), h('dd', {}, shortMoney(value.room))),
    value.own > 0 && h('div', {}, h('dt', {}, 'Your value for perks'), h('dd', {}, shortMoney(value.own))),
    h('div', {}, h('dt', {}, 'Total a day'), h('dd', {}, h('strong', {}, shortMoney(value.total)))));
  const perkTable = (value) => (value.perks.length ? table([
    { label: 'Perk', cell: (perk) => perk.name },
    { label: 'Stars', num: true, cell: (perk) => String(perk.rating) },
    { label: 'Job points', num: true, cell: (perk) => (perk.cost > 0 ? number(perk.cost) : 'Always on') },
    { label: 'What it does', cell: (perk) => perk.effect },
  ], value.perks, undefined, { cards: true }) : h('p', { className: 'muted' }, 'No perks at this rating.'));

  const now = h('div');
  const mine = h('section', { className: 'panel' }, h('h2', {}, current ? `Yours: ${job.rating}-star ${current.name}` : 'Your job'),
    !current && h('p', {}, job ? 'You have a starter job, so only your pay is counted.' : 'You do not have a job.'),
    h('div', { className: 'controls' }, amount('Your pay a day', settings.wage, (wage) => save({ wage })), current && amount('Your value for its perks, a day', settings.ownPerks, (ownPerks) => save({ ownPerks }))), now);
  const against = h('section', { className: 'panel' }, h('h2', {}, 'Compare with'),
    h('div', { className: 'controls' },
      select('Company', types.map((type) => [type.id, type.name]), offer.typeId, (value) => { fill(hiring); change({ typeId: Number(value) }); }),
      select('Stars', STARS, offer.rating, (value) => { fill(hiring); change({ rating: Number(value) }); }),
      amount('Pay offered a day', offer.pay, (pay) => change({ pay })), amount('Your value for its perks, a day', offer.own, (own) => change({ own }))),
    result,
    h('p', {}, h('button', { type: 'button', onclick: findHiring }, 'See who is hiring')), hiring);

  async function findHiring(event) {
    const button = event.currentTarget;
    const { typeId, rating } = offer;
    button.disabled = true;
    fill(hiring, h('p', { className: 'muted', role: 'status' }, 'Checking…'));
    try {
      const { companies } = await client.request('/company/search', { filters: `recruiting,type:Equal:${typeId},rating:GreaterOrEqual:${rating}`, limit: 100 });
      if (!isCurrent() || offer.typeId !== typeId || offer.rating !== rating) return;
      const ranked = rankCompanies(companies);
      fill(hiring, ranked.length ? [table([
        { label: 'Company', cell: (row) => row.name },
        { label: 'Stars', num: true, cell: (row) => String(row.rating) },
        { label: 'Staff', num: true, cell: (row) => `${row.employees.hired} of ${row.employees.capacity}` },
        { label: 'Takes in a day, per worker', num: true, cell: (row) => shortMoney(row.perWorker) },
      ], ranked.slice(0, COMPANIES_SHOWN), undefined, { cards: true }),
      h('p', { className: 'muted small' }, `${ranked.length > COMPANIES_SHOWN ? `The top ${COMPANIES_SHOWN} of ${companies.length >= 100 ? 'the first 100' : ranked.length} found. ` : ''}That is before stock and advertising, so pay will be well under it. It only shows who could afford to pay more.`)]
        : h('p', {}, `No ${pick().name} with ${rating} or more stars is hiring.`));
    } catch (error) {
      if (isCurrent()) fill(hiring, h('p', { className: 'bad' }, error.message));
    } finally {
      button.disabled = false;
    }
  }

  function draw() {
    const here = current ? worth(current, job.rating, settings.wage, settings.ownPerks) : { perks: [], best: null, pay: settings.wage, points: 0, room: 0, own: 0, total: settings.wage };
    const there = worth(pick(), offer.rating, offer.pay, offer.own);
    const gap = there.total - here.total;
    const complete = offer.pay > 0 && settings.wage > 0;
    fill(now, lines(here), current && here.best && h('p', { className: 'muted small' }, `Best use of job points: ${here.best.name}.`));
    fill(result, lines(there),
      h('p', { role: 'status' }, complete
        ? [h('strong', { className: gap > 0 ? 'good' : '' }, gap > 0 ? `Worth ${shortMoney(gap)} a day more than your job. ` : gap < 0 ? `Your job is worth ${shortMoney(-gap)} a day more. ` : 'They come out the same. '), 'Perks with no price count only if you gave them a value.']
        : 'Enter your pay and the pay on offer to compare them.'),
      there.best && h('p', { className: 'muted small' }, `Best use of job points: ${there.best.name}.`),
      perkTable(there));
  }
  fill(output, mine, against,
    how('jobs', 'Torn does not share wages, so you enter those. Perks and their costs come live from Torn. You earn one job point a day for each star. Only perks that pay plain cash, points or an item get a price, plus an oil rig’s shorter deposits and bigger bank limit. For the rest, such as energy or cheaper travel, enter what they are worth to you. Shorter deposits only pay if you reinvest straight away, and the bigger limit assumes the extra money would otherwise sit idle. Other companies may also want working stats you do not have yet.'));
  draw();
}
