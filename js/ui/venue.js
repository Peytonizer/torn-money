import { SALE_FEES } from '../config.js';
import { loadSettings, saveSettings } from '../data/settings.js';
import { h, select, shortMoney } from './dom.js';

function choose(saleVenue, done) {
  saveSettings({ ...loadSettings(), saleVenue, venueChosen: true });
  done();
}

/** The "Where you sell" menu, shown wherever the answer changes the figures. */
export const venueSelect = (done) => select('Where you sell', Object.entries(SALE_FEES).map(([key, { label }]) => [key, label]),
  loadSettings().saleVenue, (value) => choose(value, done));

/** Asks once, because it changes every profit in the app. Null when already answered. */
export function venuePrompt(done) {
  if (loadSettings().venueChosen) return null;
  return h('section', { className: 'panel' }, h('h2', {}, 'Where do you sell?'),
    h('p', {}, 'Selling in your own bazaar has no fee. The item market takes 5%, so bazaars usually leave you with more.'),
    h('div', { className: 'controls' },
      h('button', { className: 'primary', onclick: () => choose('bazaar', done) }, 'My bazaar'),
      h('button', { onclick: () => choose('market', done) }, 'Item market')));
}

/** Says what the choice of venue is worth on a sale of this size. */
export function venueTip(sales, what) {
  const { saleVenue } = loadSettings();
  if (saleVenue === 'bazaar') {
    return h('p', {}, h('strong', {}, 'Sell in your bazaar: '), `on ${what} that keeps about ${shortMoney(sales * SALE_FEES.market.fee)} the item market would take.`);
  }
  return h('p', {}, h('strong', {}, 'Tip: '), `selling in your bazaar instead would save about ${shortMoney(sales * SALE_FEES[saleVenue].fee)} in fees on ${what}.`);
}
