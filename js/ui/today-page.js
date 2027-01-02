import { torn } from '../api/torn.js';
import { BAZAAR_CHECKS, FLOOR_RULES, PLAN_TRIPS, SALE_FEES, SHOP_MARGIN } from '../config.js';
import { bestSale } from '../core/deals.js';
import { toDay } from '../core/series.js';
import { checkBazaar } from '../data/bazaar.js';
import { loadSettings } from '../data/settings.js';
import { flipFinder, loadSpare } from './flip-finder.js';
import { floorPanel } from './floor-panel.js';
import { planPanel } from './plan-panel.js';
import { recentBargains, shopPanel } from './sell-today.js';
import { heldTrades, pastSpeed } from './trades.js';
import { departure, describeBag, hours, liveTrips, refreshTraveller, shopsFor } from './trips.js';
import { venuePrompt } from './venue.js';
import { date, fill, h, money, number, shortMoney } from './dom.js';

const plural = (count) => (count === 1 ? '' : 's');

/** A short list of what to do. The detail behind each move is on Buy, Sell or Travel. */
export async function todayPage(page, { items, events, catalogue, getHistory, scanner, reload, isCurrent }) {
  const today = toDay(Date.now() / 1000);
  const byId = new Map(items.map((item) => [item.id, item]));
  const settings = loadSettings();
  const cashLine = h('p', { className: 'muted', role: 'status' }, 'Checking your money…');
  const progress = h('div', { className: 'after' });
  const plan = planPanel({ cash: settings.cash, sources: ['your bazaar', 'city shops', 'flights'] });
  const speed = (itemId, text) => [text, pastSpeed(itemId)].filter(Boolean).join(' ');

  plan.set('held', settings.trades.filter((trade) => !trade.listedAt && (trade.sellDay ?? 0) <= today && byId.has(trade.itemId)).map((trade) => {
    const item = byId.get(trade.itemId);
    const { keep, shop } = bestSale({ item, price: item.marketPrice, fee: SALE_FEES[settings.saleVenue].fee, margin: SHOP_MARGIN });
    return {
      when: 'free', what: shop ? `Sell your ${number(trade.units)} ${item.name} to the ${shop}` : `List your ${number(trade.units)} ${item.name}`, href: `#/item/${trade.itemId}`, time: 'a minute',
      profit: Math.max(0, trade.units * (keep - trade.paid)),
      why: speed(trade.itemId, shop ? `It pays ${money(keep)} each at once.` : trade.sellDay ? 'Its planned selling day is here.' : 'You bought it to sell again.'),
    };
  }));
  plan.set('resale', recentBargains().map((deal) => ({
    when: 'today', what: `Buy ${number(deal.units)} ${deal.item.name} from ${deal.offers.length === 1 ? 'a bazaar' : `${deal.offers.length} bazaars`}, then list at ${money(deal.price)}`,
    why: speed(deal.item.id, `Be quick. If it will not sell, traders pay about ${money(deal.offer)} each.`), profit: deal.profit, cost: deal.cost, time: 'minutes, then the wait to sell', href: '#/buy/bargains',
  })));
  // Not shown here: it only reports its best row to the list.
  shopPanel({ items, catalogue, isCurrent, onresult: (rows) => plan.set('city shops', rows.filter((row) => row.profit > 0).slice(0, 1).map((row) => ({
    when: 'today', what: `Buy ${number(row.units)} ${row.item.name} at ${row.shop}`, why: speed(row.item.id, 'If it will not sell, traders would still cover the cost.'),
    profit: row.profit, cost: row.units * row.cost, time: 'minutes, then the wait to sell', href: '#/buy/shops',
  }))) });

  floorPanel({ items, isCurrent, most: FLOOR_RULES.checks.today, onresult: (rows) => plan.set('shop floors', rows.slice(0, 1).map((row) => ({
    when: 'today', what: `Buy ${number(row.units)} ${row.item.name}, then sell to the ${row.offer.shop}`, why: 'The shop pays more than these sellers ask, so there is no wait. Be quick.',
    profit: row.profit, cost: row.cost, time: 'minutes', href: '#/buy/bargains',
  }))) });

  page.append(h('h1', {}, 'Today'), cashLine, venuePrompt(reload) ?? '', plan.element,
    h('p', { className: 'after' }, h('a', { className: 'button', href: '#/buy/bargains' }, 'Look for bazaar bargains')),
    heldTrades({ items, compact: true }).element, progress);

  checkBazaar({ client: torn, items, most: BAZAAR_CHECKS.today, isCurrent }).then(({ exists, open, listed, rows }) => {
    if (!isCurrent()) return;
    const undercut = rows.filter((row) => row.verdict === 'undercut');
    const cheap = rows.filter((row) => row.verdict === 'cheap');
    const toShop = rows.filter((row) => row.verdict === 'shop');
    const names = (list) => list.map((row) => `${row.item.name} to ${money(row.suggested)}`).join(', ');
    const move = { when: 'free', time: 'a minute', href: '#/sell/bazaar' };
    plan.set('your bazaar', [
      exists && !open && listed > 0 && { ...move, what: 'Open your bazaar', why: 'It is closed, so nothing in it can sell.', profit: Infinity },
      cheap.length > 0 && { ...move, what: `Raise ${cheap.length} price${plural(cheap.length)} in your bazaar`, why: names(cheap), profit: cheap.reduce((sum, row) => sum + row.quantity * (row.suggested - row.price), 0) },
      toShop.length > 0 && { ...move, what: `Sell ${toShop.map((row) => `your ${row.item.name} to the ${row.shop}`).join(' and ')}`, why: 'It pays at once, and about as much as your bazaar could.' },
      undercut.length > 0 && { ...move, what: `Lower ${undercut.length} price${plural(undercut.length)} in your bazaar`, why: `You have been undercut: ${names(undercut)}` },
    ].filter(Boolean));
  }).catch(() => { if (isCurrent()) plan.set('your bazaar', []); }); // most likely a key without access: My bazaar explains it

  let spare;
  try {
    spare = await loadSpare({ items, catalogue });
  } catch (error) {
    if (!isCurrent()) return;
    cashLine.className = 'bad';
    cashLine.textContent = error.message;
    return;
  }
  if (!isCurrent()) return;
  const { autoFill, cash, deposit } = loadSettings();
  plan.setCash(cash);
  fill(cashLine,
    spare.canEndNow && h('strong', {}, `You can end your bank deposit now with job points, for ${shortMoney(deposit.payout)}. `),
    `${shortMoney(spare.budget)} free for flips, which have to beat ${Math.round(spare.hurdleApr * 100)}% a year. `,
    !spare.bankOpen && deposit && `Your deposit pays ${shortMoney(deposit.payout)} on ${date(Math.floor(deposit.until / 86400))}. `,
    h('a', { href: '#/progress/stocks' }, autoFill ? 'Why?' : 'Enter your cash'));

  // Not awaited: a slow third party should not hold up the rest of the page.
  (async () => {
    try {
      await refreshTraveller();
      let best;
      await liveTrips(items, { most: PLAN_TRIPS, isCurrent, onplan: (trips) => { [best] = trips; } });
      plan.set('flights', best?.profit > 0 && best.perHour > 0 ? [{
        when: 'today', what: `Fly to ${best.country} for ${describeBag(best.bag)}${shopsFor(best.bag) ? `, then sell to ${shopsFor(best.bag)}` : ''}`, why: departure(best).text, cost: best.cost,
        profit: best.landing ? best.landing.expected : best.profit, time: hours(best.minutes + (best.landing?.delay ?? 0)), href: '#/travel/flights',
      }] : []);
    } catch {
      if (isCurrent()) plan.set('flights', []); // Travel says what went wrong
    }
  })();

  fill(progress, flipFinder({ items, events, getHistory, scanner, spare, plan, isCurrent }).progress);
}
