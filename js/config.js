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
};

// How long a cached history is trusted before asking for newer days.
export const HISTORY_FRESH_SECONDS = 6 * 3600;

// Item types worth scanning for seasonal effects. Weapons, armour and similar are left out because
// their price depends on the individual item's stats, so a daily average means little.
export const SCAN_TYPES = [
  'Alcohol', 'Artifact', 'Booster', 'Candy', 'Clothing', 'Collectible', 'Drug', 'Energy Drink',
  'Enhancer', 'Flower', 'Jewelry', 'Medical', 'Other', 'Plushie', 'Special', 'Supply Pack',
];
