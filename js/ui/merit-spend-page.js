import { BANK_RULES, MERIT_RESET } from '../config.js';
import { bestTerm } from '../core/allocate.js';
import { bankGain, meritsFor, spendMerits } from '../core/merit-spend.js';
import { loadSettings, saveSettings } from '../data/settings.js';
import { fill, h, how, number, select, shortMoney } from './dom.js';
import { loadSpare } from './flip-finder.js';

const LEVELS = Array.from({ length: BANK_RULES.maxMerits + 1 }, (_, level) => level);
const merits = (count) => `${number(count)} merit${count === 1 ? '' : 's'}`;

export async function meritSpendPage(page, { items, catalogue, client, isCurrent }) {
  const output = h('div', {}, h('p', { className: 'muted', role: 'status' }, 'Loading your merits…'));
  page.append(h('h1', {}, 'Spend merits'), h('p', { className: 'muted' }, 'Set the merits you want to keep, and see what the rest could earn in the bank.'), output);
  let list;
  let mine;
  let bankId;
  let baseApr;
  let pointPrice;
  let hasTci;
  try {
    const [all, user, id, terms, points, stocks] = await Promise.all([
      catalogue.getMerits(), client.request('/user/merits').then((body) => body.merits), catalogue.getBankMeritId(), catalogue.getBankTerms(),
      catalogue.getPointPrice().catch(() => null), catalogue.getStocks(), loadSpare({ items, catalogue }),
    ]);
    if (id === null) throw new Error('Torn did not list a bank interest merit.');
    [list, mine, bankId, pointPrice] = [all, user, id, points];
    ({ baseApr } = bestTerm(terms.map((term) => ({ ...term, apr: term.baseApr }))));
    const tci = stocks.find((stock) => stock.acronym === 'TCI');
    hasTci = Boolean(tci) && (loadSettings().shares[tci.id] ?? 0) >= tci.requirement;
  } catch (error) {
    if (isCurrent()) fill(output, h('p', { className: 'bad', role: 'status' }, error.message));
    return;
  }
  if (!isCurrent()) return;
  const levels = new Map(list.map((merit) => [merit.id, 0]));
  for (const { id, level } of mine.upgrades) levels.set(id, level);
  const answer = h('section', { className: 'panel' });
  const level = (id) => levels.get(id);

  function choose(id, value) {
    const meritGoals = { ...loadSettings().meritGoals };
    if (value === level(id)) delete meritGoals[id];
    else meritGoals[id] = value;
    saveSettings({ ...loadSettings(), meritGoals });
    draw();
  }

  function draw() {
    const { meritGoals, cash, deposit } = loadSettings();
    const plan = spendMerits({ levels, goals: meritGoals, available: mine.available, bankId, most: BANK_RULES.maxMerits });
    const banked = Math.min(cash + (deposit?.payout ?? 0), BANK_RULES.depositLimit);
    const gain = (from, to) => bankGain({ deposit: banked, baseApr, from, to, hasTci, rules: BANK_RULES });
    const yearly = gain(plan.bankNow, plan.bank);
    const full = plan.bankNow >= BANK_RULES.maxMerits;
    const change = plan.bank - plan.bankNow;
    const resetCost = (points) => points * pointPrice;
    const payback = (points) => `${number(Math.ceil((resetCost(points) / yearly) * 365))} days`;
    fill(answer, h('h2', {}, 'Bank interest'),
      h('p', {}, `You have ${merits(mine.available)} to spend, and bank interest is at ${plan.bankNow} of ${BANK_RULES.maxMerits}.`),
      plan.short > 0 && h('p', { className: 'warn' }, `The levels you want need ${merits(plan.short)} more than you have${plan.reset ? ', even after a reset' : ''}.`),
      plan.short > 0 ? false
        : change > 0 ? h('p', {}, h('strong', { className: 'good' }, `Take it to level ${plan.bank}, for about ${shortMoney(yearly)} more a year. `), plan.reset ? 'That needs a merit reset.' : `That takes ${merits(meritsFor(plan.bank) - meritsFor(plan.bankNow))}.`)
        : change < 0 ? h('p', {}, h('strong', { className: 'bad' }, `These choices would leave only level ${plan.bank}, costing you about ${shortMoney(-yearly)} a year.`))
        : full ? h('p', {}, h('strong', { className: 'good' }, 'It is full, so you are getting all the cash merits can earn. '), 'Spend the rest on whatever you enjoy.')
        : h('p', {}, `The next level takes ${merits(plan.bankNow + 1)}, and would add about ${shortMoney(gain(plan.bankNow, plan.bankNow + 1))} a year.`),
      plan.reset && plan.short === 0 && change > 0 && pointPrice && h('p', {}, h('strong', {}, 'Is a reset worth it? '),
        `Your first costs ${number(MERIT_RESET.first)} points (${shortMoney(resetCost(MERIT_RESET.first))}), which pays back in ${payback(MERIT_RESET.first)}. They get dearer each time, up to ${number(MERIT_RESET.most)} points (${shortMoney(resetCost(MERIT_RESET.most))}), or ${payback(MERIT_RESET.most)}. Use the book High School For Adults first if you have one, because that reset is free.`),
      plan.reset && h('p', { className: 'warn' }, 'A reset clears every upgrade, so you would then set each one again.'),
      plan.short === 0 && plan.bank < BANK_RULES.maxMerits && h('p', {}, `${merits(plan.toFull)} more would fill it, for another ${shortMoney(gain(plan.bank, BANK_RULES.maxMerits))} a year.`),
      plan.short === 0 && plan.left > 0 && h('p', { className: 'muted' }, `${merits(plan.left)} would be left over.`),
      how('meritspend', `Each level costs one merit more than the last, so ten levels take ${meritsFor(BANK_RULES.maxMerits)}. Bank interest adds ${BANK_RULES.meritStep * 100}% of the listed rate a level, and only counts from your next deposit. This assumes you keep ${shortMoney(banked)} in the bank all year, renewed at today’s best rate. Costs are from the `, h('a', { href: 'https://wiki.torn.com/wiki/Merit', rel: 'noopener' }, 'Torn wiki'), '.'));
  }

  const others = list.filter((merit) => merit.id !== bankId).sort((a, b) => level(b.id) - level(a.id) || a.name.localeCompare(b.name));
  const { meritGoals } = loadSettings();
  const row = (merit) => h('li', {}, h('div', {}, h('strong', {}, merit.name), ` is at level ${level(merit.id)}`), h('div', { className: 'muted small' }, merit.description),
    select('Level you want', LEVELS.map((value) => [value, value === level(merit.id) ? `${value} (as it is)` : value < level(merit.id) ? `${value} (give up ${level(merit.id) - value})` : String(value)]), meritGoals[merit.id] ?? level(merit.id), (value) => choose(merit.id, Number(value))));
  const have = others.filter((merit) => level(merit.id) > 0 || meritGoals[merit.id] > 0);
  const rest = others.filter((merit) => !have.includes(merit));
  draw();
  fill(output, answer, h('section', { className: 'panel' }, h('h2', {}, 'Your other merits'),
    h('p', {}, 'Each is kept as it is unless you change it. Lower one you would give up, or raise one you are working towards.'),
    have.length ? h('ul', { className: 'moves' }, have.map(row)) : h('p', { className: 'muted' }, 'You have not put merits into anything else.'),
    rest.length > 0 && h('details', {}, h('summary', {}, `Show ${number(rest.length)} you have not started`), h('ul', { className: 'moves' }, rest.map(row)))));
}
