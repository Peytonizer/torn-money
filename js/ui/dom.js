/**
 * Builds an element. Strings always become text nodes, never HTML, so names from the API cannot
 * inject markup.
 */
export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (name.startsWith('on')) element.addEventListener(name.slice(2), value);
    else if (name in element && name !== 'list') element[name] = value;
    else element.setAttribute(name, value === true ? '' : value);
  }
  element.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return element;
}

/**
 * Replaces an element's content, skipping empty values as h() does. The built-in replaceChildren
 * would print a missing part of the page as the word "null".
 */
export function fill(element, ...children) {
  element.replaceChildren(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
}

const dollars = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 0 });
export const number = (value) => dollars.format(value);
export const money = (value) => (value < 0 ? `−$${number(-value)}` : `$${number(value)}`);
export function shortMoney(value) {
  const size = Math.abs(value);
  const sign = value < 0 ? '−' : '';
  for (const [limit, suffix] of [[1e12, 't'], [1e9, 'b'], [1e6, 'm'], [1e3, 'k']]) {
    if (size >= limit) return `${sign}$${Number((size / limit).toPrecision(3))}${suffix}`;
  }
  return `${sign}$${Math.round(size)}`;
}
/** The same shorthand for things that are not money. */
export const shortNumber = (value) => shortMoney(value).replace('$', '');
/** Says which oddly cheap stock a price ignores, since it may still be there. */
export const passedOver = (odd) => `Ignores ${odd.map(({ quantity, price }) => `${number(quantity)} at ${money(price)}`).join(', ')}: cheap enough to sell first`;
export function percent(value) {
  const rounded = Math.round(value * 1000) / 10;
  return `${rounded > 0 ? '+' : rounded < 0 ? '−' : ''}${Math.abs(rounded)}%`;
}
const dateFormat = new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const date = (day) => dateFormat.format(day * 86400000);

export function table(columns, rows, rowProps = () => ({}), { cards = false } = {}) {
  // With cards, each row becomes a labelled block on narrow screens. Browsers stop treating a
  // restyled table as a table, so the roles are spelt out for screen readers.
  const role = (name) => (cards ? { role: name } : {});
  return h('div', { className: 'table-wrap' }, h('table', cards ? { className: 'cards', role: 'table' } : {},
    h('thead', role('rowgroup'), h('tr', role('row'), columns.map(({ label, num }) => h('th', { scope: 'col', className: num ? 'num' : '', ...role('columnheader') }, label)))),
    h('tbody', role('rowgroup'), rows.map((row) => h('tr', { ...role('row'), ...rowProps(row) },
      columns.map(({ label, cell, num }) => h('td', { className: num ? 'num' : '', 'data-label': label, ...role('cell') }, cell(row))))))));
}

let listCount = 0;
/** Text input with item-name suggestions. onpick gets the item once the text matches one exactly. */
export function itemPicker(items, onpick, initial) {
  const id = `items-${++listCount}`;
  const byName = new Map(items.map((item) => [item.name.toLowerCase(), item]));
  const input = h('input', { type: 'text', value: initial?.name ?? '', autocomplete: 'off', placeholder: 'Start typing a name', list: id });
  input.addEventListener('change', () => {
    const item = byName.get(input.value.trim().toLowerCase());
    if (item) onpick(item);
  });
  return h('label', { className: 'field' }, 'Item', input,
    h('datalist', { id }, items.map((item) => h('option', { value: item.name }))));
}

export function select(label, options, value, onchange) {
  const element = h('select', { onchange: () => onchange(element.value) },
    options.map(([key, text]) => h('option', { value: key, selected: String(key) === String(value) }, text)));
  return h('label', { className: 'field' }, label, element);
}

/** Accepts 1500000, 1,500,000, 1.5m or 2b. Returns null if it is not a number. */
export function parseAmount(text) {
  const match = text.trim().toLowerCase().replace(/[$,\s]/g, '').match(/^(\d+(?:\.\d+)?)([kmbt]?)$/);
  if (!match) return null;
  return Math.round(Number(match[1]) * { '': 1, k: 1e3, m: 1e6, b: 1e9, t: 1e12 }[match[2]]);
}

/** A money field that understands parseAmount's shorthand. `blank` is the value for an empty field. */
export function amountInput({ value, label, className = '', placeholder = '', onvalue, blank }) {
  const input = h('input', {
    // Not a number pad: on a phone that has no letters, so 10b could not be typed.
    type: 'text', inputMode: 'text', autocomplete: 'off', autocapitalize: 'none', className, placeholder,
    value: value === null || value === undefined ? '' : number(value), 'aria-label': label,
  });
  for (const [name, value] of [['spellcheck', 'false'], ['autocorrect', 'off']]) input.setAttribute(name, value);
  input.addEventListener('change', () => {
    const parsed = input.value.trim() === '' ? blank : parseAmount(input.value);
    input.setCustomValidity(parsed === null ? 'Enter a number, such as 1,500,000 or 1.5m' : '');
    if (parsed === null) input.reportValidity();
    else onvalue(parsed);
  });
  return input;
}
