import { SALE_FEES, SHOP_MARGIN } from '../config.js';
import { bestSale, shopOffer } from '../core/deals.js';
import { itemRecords, recordSale } from '../core/trades.js';
import { toDay } from '../core/series.js';
import { loadSettings, saveSettings } from '../data/settings.js';
import { amountInput, date, fill, h, itemLink, money, number, percent, table } from './dom.js';

const seconds = () => Math.floor(Date.now() / 1000);
let made = 0;
const newId = (itemId) => `${itemId}-${Date.now()}-${++made}`;

/** Notes a purchase. `listed` is for things put straight back on sale. */
export function addTrade({ itemId, units, paid, sellDay = null, listPrice = null, listed = false, source = 'torn' }) {
  const settings = loadSettings();
  saveSettings({ ...settings, trades: [...settings.trades, {
    id: newId(itemId), itemId, units: Math.max(1, units), paid, sellDay, listPrice, source, boughtAt: seconds(), listedAt: listed ? seconds() : null,
  }] });
}

export function duration(hours) {
  if (hours < 1) return 'under an hour';
  if (hours < 48) return `${Math.round(hours)} hour${Math.round(hours) === 1 ? '' : 's'}`;
  return `${Math.round(hours / 24)} days`;
}

/** How fast this item has sold for the user before, or null if they have not recorded any. */
export function pastSpeed(itemId) {
  const record = itemRecords(loadSettings().sales).get(itemId);
  return record?.timed ? `Yours took about ${duration(record.hours)} to sell (${record.timed} sale${record.timed === 1 ? '' : 's'}).` : null;
}

/** The held trades, with everything needed to log a sale, or just a summary if `compact`. Call draw() after changing them elsewhere. */
export function heldTrades({ items, onchange = () => {}, showEmpty = false, compact = false }) {
  const element = h('div');
  const byId = new Map(items.map((item) => [item.id, item]));
  const today = toDay(Date.now() / 1000);
  function save(changes) {
    saveSettings({ ...loadSettings(), ...changes });
    draw();
    onchange();
  }
  const edit = (id, changes) => save({ trades: loadSettings().trades.map((trade) => (trade.id === id ? { ...trade, ...changes } : trade)) });

  function soldForm(row) {
    const { saleVenue } = loadSettings();
    let price = row.listPrice ?? null;
    const units = h('input', { type: 'number', min: 1, max: row.units, step: 1, className: 'short', value: row.units });
    const problem = h('span', { className: 'bad', role: 'status' });
    return h('details', {}, h('summary', {}, 'Sold some'),
      h('div', { className: 'controls' },
        h('label', { className: 'field' }, 'Units', units),
        h('label', { className: 'field' }, 'Price each', amountInput({ value: price, label: `Price each ${row.item?.name ?? 'item'} sold for`, className: 'short', placeholder: 'e.g. 660k', blank: null, onvalue: (value) => { price = value; } })),
        h('button', { type: 'button', className: 'primary', onclick: () => {
          if (!units.value || !units.reportValidity()) return;
          if (!price) { problem.textContent = 'Enter the price first.'; return; }
          const { trades, sales } = loadSettings();
          save(recordSale({ trades, sales }, row.id, { id: newId(row.itemId), units: Number(units.value), price, fee: price === shopOffer(row.item ?? {})?.price ? 0 : SALE_FEES[saleVenue].fee, at: seconds() }));
        } }, 'Log sale')), problem);
  }

  function draw() {
    const settings = loadSettings();
    const { fee } = SALE_FEES[settings.saleVenue];
    const rows = settings.trades.map((trade) => ({ ...trade, item: byId.get(trade.itemId) }));
    if (!rows.length && !showEmpty) { fill(element); return; }
    const input = (row, field, label) => {
      const box = h('input', { type: 'number', min: 1, step: 1, className: 'short', value: Math.round(row[field]), 'aria-label': label });
      box.addEventListener('change', () => { if (box.value && box.reportValidity()) edit(row.id, { [field]: Number(box.value) }); });
      return box;
    };
    const sale = (row) => bestSale({ item: row.item, price: row.item.marketPrice, fee, margin: SHOP_MARGIN });
    const worth = (row) => sale(row).keep;
    const gain = (row) => h('span', { className: worth(row) > row.paid ? 'good' : 'bad' }, `${money(worth(row))} (${percent(worth(row) / row.paid - 1)})`);
    const toDo = (row) => {
      if (row.listedAt) return h('span', {}, `Listed ${duration((seconds() - row.listedAt) / 3600)} ago. `, h('a', { href: `#/item/${row.itemId}` }, 'Not selling? Find a buyer'));
      if (row.sellDay > today) return `Hold until about ${date(row.sellDay)}`;
      if (row.item?.marketPrice && sale(row).shop) return h('span', {}, h('strong', { className: 'good' }, 'Sell now: '), `the ${sale(row).shop} pays ${money(sale(row).price)} each at once`);
      return h('span', {}, h('strong', { className: 'good' }, 'Sell now: '), h('a', { href: `#/item/${row.itemId}` }, 'see where'));
    };
    rows.sort((a, b) => (a.sellDay ?? 0) - (b.sellDay ?? 0));
    if (compact) {
      fill(element, h('section', { className: 'panel' }, h('h2', {}, 'What you are holding to sell'),
        h('ul', { className: 'moves' }, rows.map((row) => h('li', {}, itemLink(row.item, `${number(row.units)} ${row.item?.name}`),
          h('div', { className: 'facts-line' }, row.item?.marketPrice ? h('span', {}, 'Worth ', gain(row), sale(row).shop ? ` each at the ${sale(row).shop}` : ' each at the average') : 'Worth unknown'),
          h('div', { className: 'small' }, toDo(row))))),
        h('p', {}, h('a', { href: '#/sell/trades' }, 'Log a sale or make changes'))));
      return;
    }
    fill(element, h('section', { className: 'panel' }, h('h2', {}, 'What you are holding to sell'),
      rows.length ? table([
        { label: 'Item', cell: (row) => itemLink(row.item) },
        { label: 'What to do', cell: toDo },
        { label: 'Units', num: true, cell: (row) => input(row, 'units', `Units of ${row.item?.name} bought`) },
        { label: 'Paid each', num: true, cell: (row) => input(row, 'paid', `Price paid for ${row.item?.name}`) },
        { label: 'Worth now, after fees', num: true, cell: (row) => (row.item?.marketPrice ? gain(row) : 'Unknown') },
        { label: 'Log it', cell: (row) => h('div', {}, !row.listedAt && h('button', { type: 'button', onclick: () => edit(row.id, { listedAt: seconds() }) }, 'I listed it'), soldForm(row)) },
        { label: '', cell: (row) => h('button', { type: 'button', 'aria-label': `Remove ${row.item?.name}`, onclick: () => save({ trades: loadSettings().trades.filter((trade) => trade.id !== row.id) }) }, 'Remove') },
      ], rows, undefined, { cards: true }) : h('p', { className: 'muted' }, 'Nothing yet. Use “I bought this” on a flip, or add one below.'),
      rows.length > 0 && h('p', { className: 'muted small' }, 'Tap “I listed it” when you put it on sale, and log sales soon after they happen: that is how the app learns what sells quickly for you.')));
  }
  draw();
  return { element, draw };
}
