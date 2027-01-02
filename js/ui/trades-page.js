import { itemRecords, saleProfit, undoSale } from '../core/trades.js';
import { loadSettings, saveSettings } from '../data/settings.js';
import { amountInput, date, fill, h, itemLink, itemPicker, money, number, select, table } from './dom.js';
import { addTrade, duration, heldTrades } from './trades.js';

export function tradesPage(page, { items }) {
  const byId = new Map(items.map((item) => [item.id, item]));
  const name = (row) => byId.get(row.itemId)?.name ?? 'Unknown item';
  const log = h('div');
  const held = heldTrades({ items, onchange: drawLog, showEmpty: true });

  let item = null;
  let paid = null;
  let source = 'torn';
  const units = h('input', { type: 'number', min: 1, step: 1, value: 1 });
  const problem = h('p', { className: 'status bad', role: 'status' });
  const add = h('section', { className: 'panel' }, h('h2', {}, 'Add something you bought'),
    h('div', { className: 'controls' }, itemPicker(items, (picked) => { item = picked; }),
      h('label', { className: 'field' }, 'Units', units),
      h('label', { className: 'field' }, 'Paid each', amountInput({ value: null, label: 'Paid each', placeholder: 'e.g. 600k', blank: null, onvalue: (value) => { paid = value; } })),
      select('Bought', [['torn', 'In Torn'], ['abroad', 'Abroad']], source, (value) => { source = value; }),
      h('button', { type: 'button', className: 'primary', onclick: () => {
        if (!item || !paid || !units.value || !units.checkValidity()) { problem.textContent = 'Pick an item, then enter how many and what you paid.'; return; }
        problem.textContent = '';
        addTrade({ itemId: item.id, units: Number(units.value), paid, source });
        held.draw();
      } }, 'Add')), problem);

  function drawLog() {
    const { sales } = loadSettings();
    const records = [...itemRecords(sales).values()].sort((a, b) => b.profit - a.profit);
    const total = records.reduce((sum, record) => sum + record.profit, 0);
    const tone = (value) => h('strong', { className: value > 0 ? 'good' : 'bad' }, money(value));
    fill(log, sales.length > 0 && [
      h('section', { className: 'panel' }, h('h2', {}, 'What has worked'),
        h('p', {}, 'Real profit so far: ', tone(total), ` from ${number(sales.length)} sale${sales.length === 1 ? '' : 's'}.`),
        table([
          { label: 'Item', cell: (row) => itemLink(byId.get(row.itemId)) },
          { label: 'Sales', num: true, cell: (row) => number(row.n) },
          { label: 'Units', num: true, cell: (row) => number(row.units) },
          { label: 'Profit', num: true, cell: (row) => tone(row.profit) },
          { label: 'Usual time to sell', num: true, cell: (row) => (row.timed ? `${duration(row.hours)} (${row.timed} timed)` : 'Not timed') },
        ], records, undefined, { cards: true }),
        h('p', { className: 'muted small' }, 'Time runs from “I listed it” to when you logged the sale. A few sales are only a hint.')),
      h('section', { className: 'panel' }, h('h2', {}, 'Sales'),
        table([
          { label: 'Item', cell: (row) => itemLink(byId.get(row.itemId)) },
          { label: 'Sold', cell: (row) => date(Math.floor(row.soldAt / 86400)) },
          { label: 'Units', num: true, cell: (row) => number(row.units) },
          { label: 'Paid each', num: true, cell: (row) => money(row.paid) },
          { label: 'Sold for', num: true, cell: (row) => money(row.price) },
          { label: 'Profit after any fee', num: true, cell: (row) => tone(saleProfit(row)) },
          { label: '', cell: (row) => h('button', { type: 'button', 'aria-label': `Undo the sale of ${name(row)}`, onclick: () => {
            const settings = loadSettings();
            saveSettings({ ...settings, ...undoSale(settings, row.id) });
            held.draw();
            drawLog();
          } }, 'Undo') },
        ], [...sales].reverse(), undefined, { cards: true }))]);
  }
  drawLog();
  page.append(h('h1', {}, 'Trades'), h('p', { className: 'muted' }, 'What you bought, what you sold it for, and how long it took. Kept only in this browser.'), held.element, add, log);
}
