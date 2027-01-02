import { flipFinder, loadSpare } from './flip-finder.js';
import { flipsPage } from './flips-page.js';
import { boxesPanel } from './boxes-panel.js';
import { floorPanel } from './floor-panel.js';
import { resalePanel, shopPanel } from './sell-today.js';
import { h, shortMoney } from './dom.js';

const intro = (title, text) => [h('h1', {}, title), h('p', { className: 'muted' }, text)];

export async function buyPage(page, context) {
  const { view, params, isCurrent } = context;
  if (view === 'bargains') {
    page.append(...intro('Bazaar bargains', 'Listings cheap enough to buy and sell again today.'), floorPanel(context).element, resalePanel(context));
  } else if (view === 'shops') {
    page.append(...intro('City shops', 'Buy in a city shop, then sell to players for more.'), shopPanel(context));
  } else if (view === 'boxes') {
    page.append(...intro('Boxes and packs', 'Which are worth more opened than they cost.'));
    await boxesPanel(page, context);
  } else if (view === 'seasonal' && (params.has('item') || params.has('test'))) {
    flipsPage(page, context);
  } else {
    const dips = view === 'dips';
    const money = h('p', { className: 'muted', role: 'status' }, 'Checking your money…');
    page.append(...(dips ? intro('Dips', 'Items that have just fallen below their usual price.')
      : intro('Seasonal flips', 'Buy around an event, and sell weeks or months later.')), money);
    try {
      const spare = await loadSpare(context);
      if (!isCurrent()) return;
      money.textContent = `You have ${shortMoney(spare.budget)} free for flips.`;
      const finder = flipFinder({ ...context, spare });
      page.append(finder.progress, ...(dips ? [finder.quickPanel] : [finder.nowPanel, finder.soonPanel,
        h('p', { className: 'after' }, h('a', { className: 'button', href: '#/buy/seasonal?test=1' }, 'Test any item or event'))]));
    } catch (error) {
      if (!isCurrent()) return;
      money.className = 'bad';
      money.textContent = error.message;
    }
  }
}
