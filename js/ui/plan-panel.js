import { PLAN_LENGTH } from '../config.js';
import { orderMoves } from '../core/plan.js';
import { fill, h, shortMoney, table } from './dom.js';

/**
 * The "what to do next" list. Each part of Today reports its best moves as it finishes loading.
 * A move is {when, what, why, profit, cost, time, href}.
 */
export function planPanel({ cash, sources }) {
  const element = h('section', { className: 'panel' });
  const found = new Map();
  const waiting = new Set(sources);
  function draw() {
    const moves = orderMoves([...found.values()].flat(), cash).slice(0, PLAN_LENGTH);
    fill(element, h('h2', {}, 'What to do next'),
      waiting.size > 0 && h('p', { className: 'muted', role: 'status' }, `Still checking: ${[...waiting].join(', ')}.`),
      moves.length ? table([
        { label: 'Do this', cell: (move) => h('div', {}, h('a', { href: move.href }, move.what), move.why && h('div', { className: 'muted small' }, move.why), move.short > 0 && h('div', { className: 'warn small' }, `Needs ${shortMoney(move.short)} more than the moves above leave you.`)) },
        { label: 'Profit', num: true, cell: (move) => (move.profit > 0 && Number.isFinite(move.profit) ? h('strong', { className: 'good' }, `about ${shortMoney(move.profit)}`) : '–') },
        { label: 'Cash needed', num: true, cell: (move) => (move.cost ? shortMoney(move.cost) : 'None') },
        { label: 'Takes', num: true, cell: (move) => move.time },
      ], moves, undefined, { cards: true }) : h('p', {}, waiting.size ? 'Nothing yet.' : 'Nothing stands out right now. Your money is fine where it is.'),
      h('p', { className: 'muted small' }, 'Free jobs come first, then things that can pay back today, then ones that take days. Cash is only counted once as you go down the list. Selling times are only known for things you have logged in ', h('a', { href: '#/trades' }, 'Trades'), '.'));
  }
  draw();
  return {
    element,
    setCash(value) { cash = value; draw(); },
    /** Replaces one source's moves. Sources not listed at the start can report too. */
    set(source, moves) {
      waiting.delete(source);
      found.set(source, moves);
      draw();
    },
  };
}
