import { torn } from '../api/torn.js';
import { BAZAAR_CHECKS } from '../config.js';
import { checkBazaar } from '../data/bazaar.js';
import { fill, h, itemLink, money, number, passedOver, percent, table } from './dom.js';

const VERDICTS = { shop: 'Sell to a shop', undercut: 'Undercut', cheap: 'Could ask more', fine: 'Good', alone: 'Nobody else is selling' };

/** The user's own bazaar listings, with any that should change first. */
export function bazaarPanel({ items, isCurrent }) {
  const body = h('div', {}, h('p', { className: 'muted', role: 'status' }, 'Loading your bazaar…'));
  const element = h('section', { className: 'panel' }, body);
  let facts;
  function draw(rows, problem) {
    const order = Object.keys(VERDICTS);
    const change = rows.filter((row) => ['shop', 'undercut', 'cheap'].includes(row.verdict)).length;
    const busy = rows.length < facts.total && !problem;
    fill(body,
      !facts.open && h('p', { className: 'warn' }, h('strong', {}, 'Your bazaar is closed, '), 'so nothing in it can sell.'),
      busy && h('p', { className: 'muted', role: 'status' }, `Checking prices: ${rows.length} of ${facts.total}.`),
      !busy && rows.length > 0 && h('p', {}, change ? `${number(change)} of ${number(rows.length)} could do with a change.` : 'Your prices all look good.'),
      rows.length > 0 && table([
        { label: 'Item', cell: (row) => itemLink(row.item) },
        { label: 'Listed', num: true, cell: (row) => `${number(row.quantity)} at ${money(row.price)}` },
        { label: 'Verdict', cell: (row) => h('span', { className: { shop: 'warn', undercut: 'bad', cheap: 'warn' }[row.verdict] ?? 'good' }, VERDICTS[row.verdict]) },
        { label: 'Change to', num: true, cell: (row) => (row.shop ? `${money(row.suggested)} at the ${row.shop}, paid at once` : row.suggested === row.price ? 'Leave it' : h('div', {}, h('strong', {}, money(row.suggested)), ` (${percent(row.suggested / row.price - 1)})`, row.odd.length > 0 && h('div', { className: 'muted small' }, passedOver(row.odd)))) },
      ], [...rows].sort((a, b) => order.indexOf(a.verdict) - order.indexOf(b.verdict)), undefined, { cards: true }),
      problem && h('p', { className: 'warn' }, `Checking stopped. ${problem}`),
      h('p', { className: 'muted small' }, `Compares your dearest ${BAZAAR_CHECKS.page} listings with other sellers. Gaps under 0.5% are left alone.${facts.left > 0 ? ` ${number(facts.left)} not checked, including any weapons and armour.` : ''}`));
  }
  let latest = [];
  checkBazaar({
    client: torn, items, most: BAZAAR_CHECKS.page, isCurrent,
    onstart(found) { facts = found; if (isCurrent()) draw([]); },
    onrow(row, rows) { latest = rows; if (isCurrent()) draw(rows); },
  }).catch((error) => {
    if (!isCurrent()) return;
    if (facts) draw(latest, error.message);
    else fill(body, h('p', { className: 'muted' }, `${error.message} This part needs a Limited key, or a custom key with the user selections bazaar and basic.`));
  });
  return element;
}
