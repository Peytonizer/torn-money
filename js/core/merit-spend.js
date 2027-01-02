// Where to spend merits. Bank interest is the only upgrade that pays cash, so it gets whatever the user does not
// want elsewhere.
import { bankApr } from './allocate.js';

/** Merits to take an upgrade from level 0 to `level`: level n costs n. */
export const meritsFor = (level) => (level * (level + 1)) / 2;

/** The highest level a budget reaches, starting from level 0. */
export function levelFor(budget, most) {
  let level = 0;
  while (level < most && meritsFor(level + 1) <= budget) level++;
  return level;
}

/**
 * How far bank interest can go with the user's choices.
 * levels: Map of upgrade id to level now. goals: level wanted for each, by id; missing means keep it as it is.
 * Lowering anything needs a reset, which returns every merit to be spent again.
 */
export function spendMerits({ levels, goals, available, bankId, most }) {
  const others = [...levels].filter(([id]) => id !== bankId);
  const wanted = (id, level) => goals[id] ?? level;
  const bankNow = levels.get(bankId) ?? 0;
  const reset = others.some(([id, level]) => wanted(id, level) < level);
  const held = [...levels.values()].reduce((sum, level) => sum + meritsFor(level), 0);
  const need = others.reduce((sum, [id, level]) => sum + meritsFor(wanted(id, level)), 0);
  const budget = available + held - need; // for the bank, from level 0
  const bank = levelFor(budget, most);
  return {
    reset, bankNow,
    // Without a reset the bank cannot go down, so goals that do not fit are short instead.
    bank: reset ? bank : Math.max(bank, bankNow),
    short: Math.max(0, (reset ? 0 : meritsFor(bankNow)) - budget),
    left: Math.max(0, budget - meritsFor(Math.max(bank, reset ? 0 : bankNow))),
    toFull: Math.max(0, meritsFor(most) - budget),
  };
}

/** Extra dollars a year on a deposit from moving bank interest between two levels. */
export const bankGain = ({ deposit, baseApr, from, to, hasTci, rules }) => deposit * (bankApr(baseApr, to, hasTci, rules) - bankApr(baseApr, from, hasTci, rules));
