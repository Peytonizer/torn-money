// Game rules and defaults. Every value says where it came from and when it was checked, because
// people will spend in-game money on numbers derived from these.

export const TORN_API = 'https://api.torn.com/v2';

// Torn allows 100 requests per rolling minute per user, across all their keys (torn.com/api.html,
// checked 2026-12-31). Staying at 80 leaves room for the user's other tools.
export const REQUESTS_PER_MINUTE = 80;

// Sale fees as fractions. Source: wiki.torn.com Item_Market and Bazaar, checked 2026-12-31.
export const SALE_FEES = {
  bazaar: { label: 'Bazaar (no fee)', fee: 0 },
  market: { label: 'Item market (5%)', fee: 0.05 },
  anonymous: { label: 'Item market, anonymous (15%)', fee: 0.15 },
};

// Bank terms compound at best once per term. 90 days is the longest standard term.
export const HURDLE_TERM_DAYS = 90;

export const DEFAULT_SETTINGS = {
  // Reported by weav3r.dev/stocks for a 90-day deposit with all 10 bank merits, checked
  // 2026-12-31. Deliberately a high bar: it is what a flip must beat. Users should set their own.
  hurdleApr: 0.739,
  saleVenue: 'market',
  lookbackYears: 8,
  // An assumption, not a measurement: the API has no sales volume. See core/liquidity.js.
  liquidityCap: 0.001,
  // The user's own position, typed in or loaded with a Limited key. Never leaves the browser.
  cash: 0,
  merits: 0,
  bankBusy: false,
  deposit: null, // {principal, profit, payout, until} of a running deposit, when loaded from Torn
  shares: {}, // stock id to shares held
  holdings: {}, // stock id to {progress, available, paid}, only when loaded from Torn
  rig: null, // oil rig perks and job points, only when loaded from Torn
  trades: [], // flips the user is holding: {id, itemId, units, paid, sellDay}
  autoFill: false, // reload the position from Torn whenever the page opens
  payoutValues: {}, // stock id to the user's own dollar value for one payout
};

// The automatic scan skips items where the largest sensible position is worth less than this: not
// worth the download or the trouble. A judgement.
export const MIN_POSITION = 5_000_000;

// Most of the flip budget to put in one item, because any single pattern can fail. A judgement.
export const LARGEST_FLIP_SHARE = 1 / 3;

// Background downloads stay under this, leaving room for whatever the user clicks on.
export const BACKGROUND_PER_MINUTE = 60;

// How long a cached history is trusted before asking for newer days.
export const HISTORY_FRESH_SECONDS = 6 * 3600;

// Item types worth scanning for seasonal effects. Weapons, armour and similar are left out because
// their price depends on the individual item's stats, so a daily average means little.
export const SCAN_TYPES = [
  'Alcohol', 'Artifact', 'Booster', 'Candy', 'Clothing', 'Collectible', 'Drug', 'Energy Drink',
  'Enhancer', 'Flower', 'Jewelry', 'Medical', 'Other', 'Plushie', 'Special', 'Supply Pack',
];

// Bank rules, checked 2026-12-31. Not stated by Torn's API; the UI shows them as assumptions.
// Merits: wiki.torn.com/wiki/Merit and torn.ing/bank. TCI multiplying on top of merits: a Torn
// forum formula and greasyfork.org script 529953. Deposit limit: wiki.torn.com/wiki/Bank.
export const BANK_RULES = { meritStep: 0.05, maxMerits: 10, tciBonus: 0.1, depositLimit: 2_000_000_000 };

// The API does not say whether its rates include merits. Trackers put the 90-day base at about 49%
// on 2026-12-31, so a best rate outside this range gets a warning instead of silent trust.
export const EXPECTED_BASE_APR = { low: 0.2, high: 0.65 };

// Extra points paid on Museum Day. Source: Torn City Times, May 2020, and weav3r.dev's museum guide,
// checked 2026-12-31. Assumed to be the same in every year.
export const MUSEUM_DAY_BONUS = 0.1;

// Fraction of sale value. Source: wiki.torn.com/wiki/Stock_Market, checked 2026-12-31.
export const SHARE_SALE_FEE = 0.001;

// A swap must beat holding by this share of the money raised, each year, after its costs. A
// judgement, not a game rule: share prices easily move this much.
export const SWAP_MIN_GAIN = 0.03;

// Selling from a second stock must improve the result by at least this share, or the simpler swap is
// suggested. Smaller differences are well within the error of the prices used.
export const SWAP_EXTRA_SALE_GAIN = 0.1;
