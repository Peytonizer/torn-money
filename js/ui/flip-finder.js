import { torn } from '../api/torn.js';
import { BANK_RULES, DIP_CHECKS, LARGEST_FLIP_SHARE, MIN_SOLD_DAYS, QUICK_FLIP_UNITS, SALE_FEES, SOLD_WINDOW } from '../config.js';
import { bestTerm } from '../core/allocate.js';
import { soldDays } from '../core/demand.js';
import { dipNow } from '../core/dips.js';
import { relativePrice, schedule, shareBudget } from '../core/flips.js';
import { maxUnits } from '../core/liquidity.js';
import { latest, toDay } from '../core/series.js';
import { spareMoney, valueStocks } from '../core/spare.js';
import { loadPosition } from '../data/position.js';
import { loadSettings, saveSettings } from '../data/settings.js';
import { getCheapest } from '../data/selling.js';
import { keepAwake } from './awake.js';
import { addTrade } from './trades.js';
import { date, fill, h, how, itemLink, money, number, percent, shortMoney, table } from './dom.js';

const DEAR = 0.05; // this far above the usual price for the time of year means wait

// Says when, not why: a price move near an event is not proof that the event caused it.
function timing({ event, suggested: { buyOffset } }) {
  if (buyOffset === 0) return `Start of ${event.name}`;
  return `${Math.abs(buyOffset)} days ${buyOffset > 0 ? 'after' : 'before'} ${event.name}${buyOffset > 0 ? ' starts' : ''}`;
}

/** What is free to spend on flips, and what a flip has to beat. */
export async function loadSpare({ items, catalogue }) {
  if (loadSettings().autoFill) {
    const { position } = await loadPosition({ client: torn, catalogue });
    saveSettings({ ...loadSettings(), ...position });
  }
  const settings = loadSettings();
  const [listed, terms, pointPrice] = await Promise.all([catalogue.getStocks(), catalogue.getBankTerms(), catalogue.getPointPrice()]);
  const { fee } = SALE_FEES[settings.saleVenue];
  const itemPrices = new Map(items.map((item) => [item.name.toLowerCase(), item.marketPrice]));
  const stocks = valueStocks(listed, settings, { itemPrices, pointPrice, fee });
  const { baseApr } = bestTerm(terms.map((term) => ({ ...term, apr: term.baseApr })));
  return spareMoney({ settings, stocks, baseApr, rules: BANK_RULES, now: Date.now() / 1000 });
}

/**
 * Starts the background check and keeps its panels up to date. Buy shows the panels. Today only wants
 * the best moves, which go to `plan`, so that both always agree.
 */
export function flipFinder({ items, events, getHistory, scanner, spare, plan = null, isCurrent }) {
  const today = toDay(Date.now() / 1000);
  const byId = new Map(items.map((item) => [item.id, item]));
  let settings = loadSettings();
  const progress = h('p', { className: 'muted', role: 'status' });
  const nowPanel = h('section', { className: 'panel' });
  const quickPanel = h('section', { className: 'panel' });
  const soonPanel = h('section', { className: 'panel' });
  const bought = (trade) => {
    addTrade(trade);
    settings = loadSettings();
    drawQuick();
    draw();
  };

  function buyLimit({ buyUnits, spend, price }) {
    if (buyUnits) return `${number(buyUnits)} (${shortMoney(spend)})`;
    // Each flip gets at most a share of the money, so one unit can cost too much with cash to spare.
    return spare.budget > 0 && price > spare.budget * LARGEST_FLIP_SHARE
      ? `None: one costs more than your ${shortMoney(spare.budget * LARGEST_FLIP_SHARE)} limit per item` : 'No spare cash';
  }

  const fresh = new Map(); // item id to its latest prices, or an error
  const quickly = new Map(); // item id to whether its dip is on now
  let drawingQuick = false;
  const mostToPay = (row) => Math.min(row.limit, row.price * (1 + row.gain / 2)); // keeps half the usual gain
  const cheapest = new Map(); // item id to {price, place}, null if nobody sells it, or 'failed'
  const cheapestCells = new Map();
  function fillCheapest(cell, row) {
    const live = cheapest.get(row.itemId);
    if (live === undefined) fill(cell, 'Checking…');
    else if (live === 'failed') fill(cell, 'Not available');
    else if (live === null) fill(cell, 'Nobody is selling');
    else fill(cell, h('span', { className: live.price <= mostToPay(row) ? 'good' : 'bad' }, `${money(live.price)}, ${live.place}${live.price <= mostToPay(row) ? '' : ': too dear'}`));
  }
  function cheapestCell(row) {
    const cell = h('span');
    cheapestCells.set(row.itemId, { cell, row });
    fillCheapest(cell, row);
    return cell;
  }
  // Only dips someone can buy at a good enough price right now.
  let dipRows = [];
  function planDips(rows = dipRows) {
    dipRows = rows;
    plan?.set('dips', rows.filter((row) => row.buyUnits > 0 && cheapest.get(row.itemId)?.price <= mostToPay(row)).slice(0, 2).map((row) => ({
      when: 'wait', what: `Buy up to ${number(row.buyUnits)} ${row.item.name}, paying no more than ${money(mostToPay(row))}`,
      why: `Below its usual price. ${row.wins} of ${row.n} past dips paid.`, profit: row.spend * row.gain, cost: row.spend, time: `${row.hold} days`, href: `#/item/${row.itemId}`,
    })));
  }
  let checkingCheapest = false;
  async function checkCheapest(rows) {
    if (checkingCheapest) return;
    checkingCheapest = true;
    for (const { itemId } of rows) {
      if (cheapest.has(itemId)) continue;
      cheapest.set(itemId, await getCheapest({ client: torn, itemId }).catch(() => 'failed'));
      if (!isCurrent()) return;
      const shown = cheapestCells.get(itemId);
      fillCheapest(shown.cell, shown.row);
      planDips();
    }
    checkingCheapest = false;
  }
  async function drawQuick() {
    if (drawingQuick) return; // the next redraw picks up anything newer
    drawingQuick = true;
    const held = new Set(settings.trades.map((entry) => entry.itemId));
    // Torn's item list has today's price for everything, so only likely dips need a request each.
    const likely = scanner.state.dips
      .filter((dip) => byId.has(dip.itemId) && !held.has(dip.itemId) && (!dip.usual || byId.get(dip.itemId).marketPrice <= dip.usual * (1 - dip.drop * 0.7)))
      .sort((a, b) => b.gain / b.hold - a.gain / a.hold).slice(0, DIP_CHECKS);
    for (const dip of likely) {
      if (quickly.has(dip.itemId)) continue;
      const series = await getHistory(dip.itemId).catch(() => null);
      if (!isCurrent()) return;
      const live = series && soldDays(series, SOLD_WINDOW) >= MIN_SOLD_DAYS && dipNow({ series, drop: dip.drop, today });
      quickly.set(dip.itemId, live && { ...live, units: Math.min(QUICK_FLIP_UNITS, maxUnits(latest(series, 'circulation')?.value, settings.liquidityCap)) });
    }
    drawingQuick = false;
    const rows = shareBudget(likely.filter((dip) => quickly.get(dip.itemId))
      .map((dip) => ({ ...dip, ...quickly.get(dip.itemId), item: byId.get(dip.itemId) })), spare.budget, LARGEST_FLIP_SHARE);
    const scanning = scanner.state.status === 'running';
    fill(quickPanel, h('h2', {}, 'Just dropped, and usually bounce back'),
      h('p', { className: 'muted' }, 'You hold these for 3 to 14 days, so they are a bet on the price, not a quick sale.'),
      rows.length ? table([
        { label: 'Item', cell: (row) => itemLink(row.item) },
        { label: 'Below usual', num: true, extra: true, cell: (row) => percent(-row.below) },
        { label: 'Buy up to', num: true, cell: (row) => buyLimit(row) },
        { label: 'Latest daily average', num: true, extra: true, cell: (row) => money(row.price) },
        { label: 'Pay no more than', num: true, cell: (row) => money(mostToPay(row)) },
        { label: 'Cheapest now', num: true, cell: (row) => cheapestCell(row) },
        { label: 'Usual gain', num: true, cell: (row) => percent(row.gain) },
        { label: 'Past dips that paid', num: true, cell: (row) => `${row.wins} of ${row.n}` },
        { label: 'Worst', num: true, cell: (row) => percent(row.worst) },
        { label: 'Sell after', num: true, cell: (row) => `${row.hold} days` },
        { label: '', cell: (row) => h('button', { onclick: () => bought({ itemId: row.itemId, units: row.buyUnits, paid: row.price, sellDay: today + row.hold }) }, 'I bought this') },
      ], rows, undefined, { cards: true })
        : h('p', {}, scanning ? 'Nothing yet. This fills in as items are checked.' : 'No good dips today. They come and go, so look again tomorrow.'),
      rows.length > 0 && h('p', { className: 'muted small' }, 'A drop can be the start of a lasting fall. If it has not recovered by the sell date, sell anyway.'),
      rows.length > 0 && how('dips', `Only shows items that sold on at least ${MIN_SOLD_DAYS} of the last ${SOLD_WINDOW} days. The gains were measured on daily averages. “Cheapest now” is a live listing: if it is over the most to pay, skip it. Dips and seasonal flips share the same cash.`));
    checkCheapest(rows);
    planDips(rows);
  }

  let drawing = 0;
  async function draw() {
    const mine = ++drawing;
    const { now, soon } = schedule(scanner.state.records, events, today);
    const held = new Set(settings.trades.map((entry) => entry.itemId));
    const open = now.filter((entry) => !held.has(entry.itemId) && byId.has(entry.itemId));
    for (const entry of open) {
      if (!fresh.has(entry.itemId)) fresh.set(entry.itemId, await getHistory(entry.itemId).catch(() => null));
      if (mine !== drawing || !isCurrent()) return;
    }
    const priced = open.map((entry) => {
      const series = fresh.get(entry.itemId);
      const last = series && latest(series, 'price');
      const relative = last && relativePrice(series, last.day);
      return {
        ...entry, item: byId.get(entry.itemId), price: last?.value ?? 0,
        units: series ? maxUnits(latest(series, 'circulation')?.value, settings.liquidityCap) : 0,
        slow: !series || soldDays(series, SOLD_WINDOW) < MIN_SOLD_DAYS,
        relative, dear: relative && entry.usualRelative ? relative > entry.usualRelative + DEAR : false,
      };
    });
    const buy = shareBudget(priced.filter((entry) => entry.price && !entry.dear && !entry.slow), spare.budget, LARGEST_FLIP_SHARE);
    const wait = priced.filter((entry) => entry.dear);
    plan?.set('longer flips', buy.filter((row) => row.buyUnits > 0).slice(0, 1).map((row) => ({
      when: 'wait', what: `Buy up to ${number(row.buyUnits)} ${row.item.name}`, why: `${timing(row)}. Won ${row.wins} of ${row.n} years. Priced on averages, so check it first.`,
      profit: row.spend * row.gain, cost: row.spend, time: `${row.sellDay - today} days`, href: `#/item/${row.itemId}?event=${row.eventId}`,
    })));
    const scanning = scanner.state.status === 'running';
    let nothingToBuy = 'Nothing passes the checks today. Your money is better off in the bank or stocks.';
    if (scanning) nothingToBuy = 'Nothing yet. This fills in as items are checked.';
    else if (now.some((entry) => held.has(entry.itemId))) nothingToBuy = 'Nothing else to buy today.';
    const columns = [
      { label: 'Item', cell: (row) => h('a', { href: `#/item/${row.itemId}?event=${row.eventId}` }, row.item.name) },
      { label: 'Timing', cell: (row) => timing(row) },
    ];
    const evidence = [
      { label: 'Usual extra gain', num: true, cell: (row) => percent(row.gain) },
      { label: 'Years won', num: true, cell: (row) => h('a', { href: `#/buy/seasonal?item=${row.itemId}&event=${row.eventId}` }, `${row.wins} of ${row.n}`) },
      { label: 'Worst year', num: true, cell: (row) => percent(row.worst) },
    ];
    fill(nowPanel, h('h2', {}, 'Buy now'),
      buy.length ? table([
        ...columns,
        { label: 'Buy up to', num: true, cell: (row) => buyLimit(row) },
        { label: 'Latest daily average', num: true, cell: (row) => money(row.price) },
        ...evidence,
        { label: 'Sell around', num: true, cell: (row) => `${date(row.sellDay)} (${row.sellDay - row.buyDay} days)` },
        { label: '', cell: (row) => h('button', { onclick: () => bought({ itemId: row.itemId, units: row.buyUnits, paid: row.price, sellDay: row.sellDay }) }, 'I bought this') },
      ], buy, undefined, { cards: true }) : h('p', {}, nothingToBuy),
      wait.length > 0 && h('p', {}, `In season, but dearer than usual for this time of year, so not worth buying yet: ${wait.map((row) => row.item.name).join(', ')}.`),
      buy.length > 0 && h('p', { className: 'muted small' }, 'Prices are daily averages, so check Torn before buying. Some of these will still be luck, so spread your money.'),
      how('seasonal', 'Extra gain is over what the money would otherwise earn, after the sale fee. Every item is tested against every event, and with that many tests some pass by chance.'));
    fill(soonPanel, h('h2', {}, 'Next 30 days'),
      soon.length ? table([
        ...columns, { label: 'Buy around', num: true, cell: (row) => date(row.buyDay) }, ...evidence,
        { label: 'Sell around', num: true, cell: (row) => `${date(row.sellDay)} (${row.sellDay - row.buyDay} days)` },
      ], soon.filter((row) => byId.has(row.itemId)).map((row) => ({ ...row, item: byId.get(row.itemId) })), undefined, { cards: true })
        : h('p', { className: 'muted' }, scanning ? 'Nothing yet.' : 'Nothing passes the checks.'));
  }

  let lastDraw = 0;
  function onScan(state) {
    keepAwake(state.status === 'running');
    if (!isCurrent()) { stop(); return; }
    const minutes = Math.ceil(((state.total - state.done) * 6) / 60);
    progress.className = state.status === 'failed' ? 'bad' : 'muted';
    progress.textContent = {
      idle: '',
      running: `Checking past prices: ${number(state.done)} of ${number(state.total)} items, up to ${minutes} minute${minutes === 1 ? '' : 's'} left. Keep the app on screen.`,
      done: '',
      elsewhere: 'Another tab is checking items. This page shows what it had found when you opened it.',
      failed: `Checking stopped: ${state.error} It carries on when you come back to this page.`,
    }[state.status];
    if (state.status !== 'running' || Date.now() - lastDraw > 5000) {
      lastDraw = Date.now();
      drawQuick();
      draw();
    }
  }
  const stop = scanner.subscribe(onScan);
  onScan(scanner.state);
  scanner.start({ items, events, settings, hurdleApr: spare.hurdleApr });
  return { progress, quickPanel, nowPanel, soonPanel };
}
