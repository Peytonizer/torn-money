import { torn } from '../api/torn.js';
import { BANK_RULES, DIP_CHECKS, LARGEST_FLIP_SHARE, QUICK_FLIP_UNITS, SALE_FEES } from '../config.js';
import { dipNow } from '../core/dips.js';
import { bestTerm } from '../core/allocate.js';
import { relativePrice, schedule, shareBudget } from '../core/flips.js';
import { maxUnits } from '../core/liquidity.js';
import { latest, toDay } from '../core/series.js';
import { spareMoney, valueStocks } from '../core/spare.js';
import { loadPosition } from '../data/position.js';
import { loadSettings, saveSettings } from '../data/settings.js';
import { keepAwake } from './awake.js';
import { currentTrips, departure, describeBag, hours, refreshTraveller } from './trips.js';
import { getCheapest } from '../data/selling.js';
import { resalePanel, shopPanel } from './sell-today.js';
import { venuePrompt, venueTip } from './venue.js';
import { date, fill, h, money, number, percent, shortMoney, table } from './dom.js';

const DEAR = 0.05; // this far above the usual price for the time of year means wait

// Says when, not why: a price move near an event is not proof that the event caused it.
function timing({ event, suggested: { buyOffset } }) {
  if (buyOffset === 0) return `Start of ${event.name}`;
  return `${Math.abs(buyOffset)} days ${buyOffset > 0 ? 'after' : 'before'} ${event.name}${buyOffset > 0 ? ' starts' : ''}`;
}

export async function todayPage(page, { items, events, catalogue, getHistory, scanner, reload, isCurrent }) {
  const today = toDay(Date.now() / 1000);
  const byId = new Map(items.map((item) => [item.id, item]));
  let settings = loadSettings();
  const status = h('p', { className: 'status', role: 'status' }, 'Checking your money…');
  const moneyPanel = h('section', { className: 'panel' }, h('h2', {}, 'Your money'), status);
  const nowPanel = h('section', { className: 'panel' });
  const quickPanel = h('section', { className: 'panel' });
  const soonPanel = h('section', { className: 'panel' });
  const heldPanel = h('div');
  const progress = h('p', { className: 'muted', role: 'status' });
  const tripPanel = h('section', { className: 'panel' }, h('h2', {}, 'Best flight'), h('p', { className: 'muted' }, 'Loading foreign stock…'));
  page.append(h('h1', {}, 'Today'), progress, venuePrompt(reload) ?? '', heldPanel, shopPanel({ items, catalogue, isCurrent }), resalePanel({ items, isCurrent }), quickPanel, nowPanel, tripPanel, soonPanel, moneyPanel);

  let spare;
  try {
    if (settings.autoFill) {
      const { position } = await loadPosition({ client: torn, catalogue });
      saveSettings({ ...loadSettings(), ...position });
      settings = loadSettings();
    }
    const [listed, terms, pointPrice] = await Promise.all([catalogue.getStocks(), catalogue.getBankTerms(), catalogue.getPointPrice()]);
    if (!isCurrent()) return;
    const { fee } = SALE_FEES[settings.saleVenue];
    const itemPrices = new Map(items.map((item) => [item.name.toLowerCase(), item.marketPrice]));
    const stocks = valueStocks(listed, settings, { itemPrices, pointPrice, fee });
    const { baseApr } = bestTerm(terms.map((term) => ({ ...term, apr: term.baseApr })));
    spare = spareMoney({ settings, stocks, baseApr, rules: BANK_RULES, now: Date.now() / 1000 });
  } catch (error) {
    if (!isCurrent()) return;
    status.className = 'status bad';
    status.textContent = error.message;
    return;
  }

  // Not awaited: a slow third party should not hold up the rest of the page.
  (async () => {
    let content;
    try {
      await refreshTraveller();
      const [best] = await currentTrips(items);
      content = best?.profit > 0
        ? [h('p', {}, h('strong', {}, `${best.country}: `), `buy ${describeBag(best.bag)}. About ${shortMoney(best.profit)} profit for a ${hours(best.minutes)} round trip. Take ${shortMoney(best.cost)}.`),
          venueTip(best.sales, 'this trip'),
          h('p', { className: departure(best).tone }, departure(best).text)]
        : [h('p', {}, `No flight makes a profit with what is in stock now${settings.cash ? ` and the ${shortMoney(settings.cash)} you have` : ''}.`)];
    } catch (error) {
      content = [h('p', { className: 'muted' }, error.message)];
    }
    if (isCurrent()) fill(tripPanel, h('h2', {}, 'Best flight'), content, h('p', {}, h('a', { href: '#/travel' }, 'Compare every country')));
  })();

  const target = `${Math.round(spare.hurdleApr * 100)}% a year`;
  fill(moneyPanel, h('h2', {}, 'Your money'),
    spare.canEndNow && h('p', {}, h('strong', {}, 'You can end your bank deposit now with job points. '), `It would pay back ${shortMoney(settings.deposit.payout)}.`),
    !spare.bankOpen && settings.deposit && h('p', {}, `Your deposit pays back ${shortMoney(settings.deposit.payout)} on ${date(Math.floor(settings.deposit.until / 86400))}.`),
    h('p', {}, spare.against === 'stocks'
      ? `${shortMoney(spare.budget)} is free for flips${spare.bankOpen ? ` after filling the bank to ${shortMoney(spare.limit)}` : ''}. It has to beat ${target}, the best stock block you could buy instead.`
      : `${shortMoney(spare.budget)} is free. The bank has room for it, so a flip has to beat ${target}.`),
    !settings.autoFill && h('p', { className: 'muted' }, 'Enter your cash on the Stocks and bank page, or load it there with a Limited key.'),
    h('p', {}, h('a', { href: '#/stocks' }, 'See the full stock and bank plan'), ' or ', h('a', { href: '#/networth' }, 'where your net worth is heading')));

  function buyLimit({ buyUnits, spend, price }) {
    if (buyUnits) return `${number(buyUnits)} (${shortMoney(spend)})`;
    // Each flip gets at most a share of the money, so one unit can cost too much with cash to spare.
    return spare.budget > 0 && price > spare.budget * LARGEST_FLIP_SHARE
      ? `None: one costs more than your ${shortMoney(spare.budget * LARGEST_FLIP_SHARE)} limit per item` : 'No spare cash';
  }

  const saveTrades = (trades) => {
    settings = { ...loadSettings(), trades };
    saveSettings(settings);
    drawHeld();
    drawQuick();
    draw();
  };

  async function drawHeld() {
    if (!settings.trades.length) { fill(heldPanel); return; }
    const { fee } = SALE_FEES[settings.saleVenue];
    const rows = await Promise.all(settings.trades.map(async (entry) => {
      const series = await getHistory(entry.itemId).catch(() => []);
      return { ...entry, item: byId.get(entry.itemId), price: latest(series, 'price')?.value ?? null };
    }));
    if (!isCurrent()) return;
    const edit = (entry, field, label) => {
      const input = h('input', { type: 'number', min: 1, step: 1, className: 'short', value: Math.round(entry[field]), 'aria-label': label });
      input.addEventListener('change', () => {
        if (input.value && input.reportValidity()) saveTrades(settings.trades.map((trade) => (trade.id === entry.id ? { ...trade, [field]: Number(input.value) } : trade)));
      });
      return input;
    };
    fill(heldPanel, h('section', { className: 'panel' }, h('h2', {}, 'Flips you are holding'),
      table([
        { label: 'Item', cell: (row) => row.item?.name ?? 'Unknown item' },
        { label: 'What to do', cell: (row) => (row.sellDay <= today ? h('span', {}, h('strong', { className: 'good' }, 'Sell now: '), h('a', { href: `#/deals?item=${row.itemId}` }, 'see where')) : `Hold until about ${date(row.sellDay)}`) },
        { label: 'Units', num: true, cell: (row) => edit(row, 'units', `Units of ${row.item?.name} bought`) },
        { label: 'Paid each', num: true, cell: (row) => edit(row, 'paid', `Price paid for ${row.item?.name}`) },
        { label: 'Worth now, after fees', num: true, cell: (row) => (row.price ? h('span', { className: row.price * (1 - fee) > row.paid ? 'good' : 'bad' }, `${money(row.price * (1 - fee))} (${percent((row.price * (1 - fee)) / row.paid - 1)})`) : 'Unknown') },
        { label: '', cell: (row) => h('button', { onclick: () => saveTrades(settings.trades.filter((trade) => trade.id !== row.id)) }, 'Remove') },
      ], rows.sort((a, b) => a.sellDay - b.sellDay), undefined, { cards: true })));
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
      const live = series && dipNow({ series, drop: dip.drop, today });
      quickly.set(dip.itemId, live && { ...live, units: Math.min(QUICK_FLIP_UNITS, maxUnits(latest(series, 'circulation')?.value, settings.liquidityCap)) });
    }
    drawingQuick = false;
    const rows = shareBudget(likely.filter((dip) => quickly.get(dip.itemId))
      .map((dip) => ({ ...dip, ...quickly.get(dip.itemId), item: byId.get(dip.itemId) })), spare.budget, LARGEST_FLIP_SHARE);
    const scanning = scanner.state.status === 'running';
    fill(quickPanel, h('h2', {}, 'Flips that take a few days'),
      h('p', { className: 'muted' }, 'Items that just dropped below their usual price, and have usually bounced back. You hold these for 3 to 14 days, so they are a bet on the price, not a quick sale.'),
      rows.length ? table([
        { label: 'Item', cell: (row) => h('a', { href: `#/prices?item=${row.itemId}` }, row.item.name) },
        { label: 'Below usual', num: true, cell: (row) => percent(-row.below) },
        { label: 'Buy up to', num: true, cell: (row) => buyLimit(row) },
        { label: 'Latest daily average', num: true, cell: (row) => money(row.price) },
        { label: 'Pay no more than', num: true, cell: (row) => money(mostToPay(row)) },
        { label: 'Cheapest now', num: true, cell: (row) => cheapestCell(row) },
        { label: 'Usual gain', num: true, cell: (row) => percent(row.gain) },
        { label: 'Past dips that paid', num: true, cell: (row) => `${row.wins} of ${row.n}` },
        { label: 'Worst', num: true, cell: (row) => percent(row.worst) },
        { label: 'Sell after', num: true, cell: (row) => `${row.hold} days` },
        { label: '', cell: (row) => h('button', { onclick: () => saveTrades([...settings.trades, {
          id: `${row.itemId}-${Date.now()}`, itemId: row.itemId, units: Math.max(1, row.buyUnits), paid: row.price, sellDay: today + row.hold,
        }]) }, 'I bought this') },
      ], rows, undefined, { cards: true })
        : h('p', {}, scanning ? 'Nothing yet. This fills in as items are checked.' : 'No good dips today. They come and go, so look again tomorrow.'),
      rows.length > 0 && h('p', { className: 'muted small' }, 'A drop can also be the start of a lasting fall, for example after a game change. If it has not recovered by the sell date, sell anyway. Quick flips and the longer flips below share the same cash.'),
      rows.length > 0 && h('p', { className: 'muted small' }, 'The gains were measured on daily averages. “Cheapest now” is a live listing: if it is over the most to pay, skip it.'));
    checkCheapest(rows);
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
        relative, dear: relative && entry.usualRelative ? relative > entry.usualRelative + DEAR : false,
      };
    });
    const buy = shareBudget(priced.filter((entry) => entry.price && !entry.dear), spare.budget, LARGEST_FLIP_SHARE);
    const wait = priced.filter((entry) => entry.dear);
    const scanning = scanner.state.status === 'running';
    let nothingToBuy = 'Nothing passes the checks today. Your money is better off in the bank or stocks.';
    if (scanning) nothingToBuy = 'Nothing yet. This fills in as items are checked.';
    else if (now.some((entry) => held.has(entry.itemId))) nothingToBuy = 'Nothing else to buy today.';
    const columns = [
      { label: 'Item', cell: (row) => h('a', { href: `#/flips?item=${row.itemId}&event=${row.eventId}` }, row.item.name) },
      { label: 'Timing', cell: (row) => timing(row) },
    ];
    const evidence = [
      { label: 'Usual extra gain', num: true, cell: (row) => percent(row.gain) },
      { label: 'Years won', num: true, cell: (row) => `${row.wins} of ${row.n}` },
      { label: 'Worst year', num: true, cell: (row) => percent(row.worst) },
    ];
    fill(nowPanel, h('h2', {}, 'Longer flips: buy now'),
      buy.length ? table([
        ...columns,
        { label: 'Buy up to', num: true, cell: (row) => buyLimit(row) },
        { label: 'Latest daily average', num: true, cell: (row) => money(row.price) },
        ...evidence,
        { label: 'Sell around', num: true, cell: (row) => `${date(row.sellDay)} (${row.sellDay - row.buyDay} days)` },
        { label: '', cell: (row) => h('button', { onclick: () => saveTrades([...settings.trades, {
          id: `${row.itemId}-${Date.now()}`, itemId: row.itemId, units: Math.max(1, row.buyUnits), paid: row.price, sellDay: row.sellDay,
        }]) }, 'I bought this') },
      ], buy, undefined, { cards: true }) : h('p', {}, nothingToBuy),
      wait.length > 0 && h('p', {}, `In season, but dearer than usual for this time of year, so not worth buying yet: ${wait.map((row) => row.item.name).join(', ')}.`),
      h('p', { className: 'muted small' }, 'Extra gain is over what the money would otherwise earn, after the sale fee. Prices are daily averages, so check Torn before buying. With this many items tested, some of these will still be luck: spread your money.'));
    fill(soonPanel, h('h2', {}, 'Longer flips: next 30 days'),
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
      running: `Checking ${number(state.total)} items against every event: ${number(state.done)} done, up to ${minutes} minute${minutes === 1 ? '' : 's'} left. You can use other pages, but keep the app on screen. If you leave, it carries on when you come back.`,
      done: `All ${number(state.total)} items checked. Prices below are refreshed each time you open this page.`,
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
  drawHeld();
  onScan(scanner.state);
  scanner.start({ items, events, settings, hurdleApr: spare.hurdleApr });
}
