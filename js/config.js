// Game rules and defaults. Every value says where it came from and when it was checked, because
// people will spend in-game money on numbers derived from these.

export const TORN_API = 'https://api.torn.com/v2';

// Torn allows 100 requests per rolling minute per user, across all their keys (torn.com/api.html,
// checked 2026-12-31). Staying at 80 leaves room for the user's other tools.
export const REQUESTS_PER_MINUTE = 80;

// Sale fees as fractions. Source: wiki.torn.com Item_Market and Bazaar, checked 2026-12-31.
export const SALE_FEES = {
  // Checked 2026-12-31 on 38 common items: bazaar prices were typically level with the item market
  // average, and all 38 paid more in a bazaar once the 5% fee was counted.
  bazaar: { label: 'Bazaar (no fee)', fee: 0 },
  market: { label: 'Item market (5%)', fee: 0.05 },
  anonymous: { label: 'Item market, anonymous (15%)', fee: 0.15 },
};

// Bank terms compound at best once per term. 90 days is the longest standard term.
export const HURDLE_TERM_DAYS = 90;

// The year net worth is planned for. Later years take over once it ends.
export const GOAL_YEAR = 2027;

export const DEFAULT_SETTINGS = {
  // Reported by weav3r.dev/stocks for a 90-day deposit with all 10 bank merits, checked
  // 2026-12-31. Deliberately a high bar: it is what a flip must beat. Users should set their own.
  hurdleApr: 0.739,
  saleVenue: 'market',
  venueChosen: false, // whether the user has said where they sell
  lookbackYears: 8,
  // An assumption, not a measurement: the API has no sales volume. See core/liquidity.js.
  liquidityCap: 0.001,
  // The user's own position, typed in or loaded with a Limited key. Never leaves the browser.
  cash: 0,
  merits: 0,
  bankBusy: false,
  fillBank: true, // fill the bank before buying shares
  deposit: null, // {principal, profit, payout, until, start} of a running deposit, when loaded from Torn
  shares: {}, // stock id to shares held
  holdings: {}, // stock id to {progress, available, paid}, only when loaded from Torn
  wage: 0, // the user's own pay a day, typed in
  ownPerks: 0, // and what they reckon their job's perks are worth a day
  offer: null, // the job being compared: {typeId, rating, pay, own}
  rig: null, // oil rig perks and job points, only when loaded from Torn
  // What the user is holding to resell: {id, itemId, units, paid, sellDay, boughtAt, listedAt, listPrice, source}
  trades: [],
  sales: [], // what they have sold: see core/trades.js
  autoFill: false, // reload the position from Torn whenever the page opens
  // How the user flies. `edited` stops Torn's values replacing their own choice.
  travel: { method: 'Standard', capacity: 10, book: false, edited: false },
  netWorthTarget: 0,
  extraPerDay: 0, // the user's own figure for profit outside the bank and stocks
  payoutValues: {}, // stock id to the user's own dollar value for one payout
  battleTarget: 0, // total battle stats the user is aiming for
  flyHours: 2, // hours a day in the air, for judging travel upgrades. A starting point for the user to change
  suitcase: null, // which suitcase the user has, once they have said
  meritGoals: {}, // merit upgrade id to the level the user wants, where that is not the level they have
  courseGoal: 'money', // what they want from education
  hiddenAwards: [], // awards the user is not chasing, as 'honor:12' or 'medal:3'
};

// Battle stats: how Torn's records are sampled, and the ways of projecting them that compete. Judgements.
export const BATTLE_SAMPLING = { step: 28, history: 1120, horizon: 168, minChecks: 3 }; // days
export const BATTLE_MODELS = [
  { days: 168, label: 'your pace over the last six months' },
  { days: 84, label: 'your pace over the last 12 weeks' },
  { days: 364, label: 'your pace over the last year' },
  { days: 168, compound: true, label: 'your percentage growth over the last six months' },
];
// Honours for battle stats. Source: tornstats.com/honors, checked 2027-01-01.
export const BATTLE_TARGETS = {
  strength: [['Abaddon', 1e6], ['Powerhouse', 1e7], ['Mighty Roar', 1e8], ['Well Built', 1e9]],
  defense: [['Behemoth', 1e6], ['Reinforced', 1e7], ['Bulletproof', 1e8], ['Shielded', 1e9]],
  speed: [['Supersonic', 1e6], ['Turbocharged', 1e7], ['Lightspeed', 1e8], ['Arrowshot', 1e9]],
  dexterity: [['Draco', 1e6], ['Freerunner', 1e7], ['Alpinist', 1e8], ['Funambulist', 1e9]],
  total: [['Lean', 100], ['Fit', 1e3], ['Healthy', 1e4], ['Toned', 1e5], ['Athletic', 1e6], ['Conditioned', 1e7], ['Pumped', 1e8], ['Jacked', 1e9], ['Ripped', 1e10], ['Shredded', 1e11]],
};

// Display choices for the Merits page, not measurements.
export const AWARD_LISTS = { closeFrom: 0.5, closeLimit: 25, commonLimit: 20, soonDays: 14, fastDays: 60, fastLimit: 15, buyMost: 250_000_000, buyLimit: 15 };
export const PACE_DAYS = 60; // how far back a player's pace is measured. A judgement
// Points for one energy or nerve refill. Source: wiki.torn.com/wiki/Point, which notes the rise from 25 on
// 27 August 2024. Checked 2027-01-02.
export const REFILL_POINTS = 30;
export const XANAX_ENERGY = 250; // wiki.torn.com/wiki/Drug, checked 2027-01-02
// How points are judged: held for about a month, a deposit and half a year, over as many years. Judgements.
export const POINT_HOLDS = { days: [30, 90, 180], years: 8 };

// Earnings from the trade log: how far back to look, and how much is needed before a yearly return means
// anything. Judgements.
export const EARNER_RULES = { window: 90, minSales: 10, minDays: 30 };
export const COMPANIES_SHOWN = 10; // most hiring companies to list

// Sell to a shop unless listing would leave over this much more. A shop pays at once, and where nobody has a
// use for an item, such as Bearer Bonds, no player has a reason to pay more than the shop. A judgement.
export const SHOP_MARGIN = 0.01;

// Buying under a city shop's price to sell straight to it. The money is certain, so the bar is low: enough to be
// worth a few taps. Judgements.
export const FLOOR_RULES = { near: 0.01, minProfit: 25_000, checks: { page: 12, today: 3 } };

// What raises travel capacity or speed. Source: torntravel.com/handbook (capacity, upgrades-items and
// companies-factions), with suitcases also on wiki.torn.com, checked 2027-01-02. Only the largest suitcase counts.
export const SUITCASES = { none: ['None', 0], small: ['Small', 1, 'Small Suitcase'], medium: ['Medium', 2, 'Medium Suitcase'], large: ['Large', 3, 'Large Suitcase'] };
export const TRAVEL_BOOK_ITEMS = 10; // "Smuggling For Beginners", for 31 days
export const CRUISE_ITEMS = 5; // a 10-star Cruise Line, counting its 3-star perk

// Course times. Education Length merits take 2% each (tornlife.com, from the wiki) and a WSU block 10%
// (tornstats.com guide 45). A public copy of Torn's course page shows 40% off in all, so they add up. Checked 2027-01-02.
export const EDUCATION_RULES = { meritStep: 0.02, wsu: 0.1 };
export const COURSES_SHOWN = 8;

// A merit reset costs 500 points the first time and 250 more each time after, up to 5,000. Source:
// wiki.torn.com/wiki/Merit, checked 2027-01-02. The book High School For Adults gives a free one.
export const MERIT_RESET = { first: 500, most: 5000 };

// When to change one of your bazaar prices: this far above the competition, or this far under what you
// could ask. Judgements: busy items sit within 0.5% of each other.
export const REPRICE_RULES = { undercutBy: 0.005, raiseBy: 0.03 };
export const BAZAAR_CHECKS = { page: 30, today: 6 }; // most of your listings to check, dearest first
export const PLAN_LENGTH = 6; // most moves to show on Today
export const PLAN_TRIPS = 3; // best few trips to price live on Today

// One-way base minutes, checked 2026-12-31: torntravel.com/handbook/destinations-overview and
// torn.ing/flight-times agree to within a minute. Real flights vary by about 3% either way.
// `code` is YATA's. Fares are the handbook's, for a round trip or one way it does not say, so the
// app charges them once per trip and calls the profit approximate.
export const COUNTRIES = [
  { code: 'mex', name: 'Mexico', minutes: 25, fare: 2_760 },
  { code: 'cay', name: 'Cayman Islands', minutes: 33, fare: 3_720 },
  { code: 'can', name: 'Canada', minutes: 39, fare: 4_360 },
  { code: 'haw', name: 'Hawaii', minutes: 127, fare: 14_250 },
  { code: 'uni', name: 'United Kingdom', minutes: 151, fare: 16_920 },
  { code: 'arg', name: 'Argentina', minutes: 158, fare: 17_770 },
  { code: 'swi', name: 'Switzerland', minutes: 166, fare: 18_620 },
  { code: 'jap', name: 'Japan', minutes: 213, fare: 23_930 },
  { code: 'chi', name: 'China', minutes: 229, fare: 25_740 },
  { code: 'uae', name: 'UAE', minutes: 257, fare: 26_700 },
  { code: 'sou', name: 'South Africa', minutes: 282, fare: 31_590 },
];

// Same sources. Base capacity is before suitcases, faction and job perks. Free flights with an
// airstrip are reported; free private flights are assumed. Names are Torn's own.
export const FLY_METHODS = {
  Standard: { label: 'Standard', time: 1, capacity: 10, paysFare: true },
  Airstrip: { label: 'Airstrip', time: 0.7, capacity: 15 },
  Private: { label: 'Private jet (WLT)', time: 0.5, capacity: 15 },
  Business: { label: 'Business class ticket', time: 0.3, capacity: 15, ticket: 'Business Class Ticket' },
};
// How far shelves stray from their usual habits, as multipliers either way. Chosen on public readings
// from 20-26 December 2026 and checked on 26-31 December: see the README for how it scored.
export const SHELF_SPREAD = { rateSpread: 2, waitSpread: 1.1, lastSpread: 1.7 };
export const LEAVE_DELAYS = Array.from({ length: 13 }, (_, i) => i * 15); // minutes: up to three hours
// Landings further ahead than this (minutes) are a rough guide. On 26-31 December 2026 forecasts stopped
// beating each shelf's own average at about three hours, which is also why longer waits are not offered.
export const ROUGH_AFTER = 180;
export const LEAVE_MIN_GAIN = 0.2; // extra chance of stock that makes waiting worth suggesting
export const GOOD_CHANCE = 0.7;
export const RESTOCK_FEED_MAX_AGE = 45 * 60; // seconds; older habits are not used to forecast

export const TRAVEL_BOOK_TIME = 0.75; // "Mailing Yourself Abroad" cuts flights by 25%: same sources

// Weapons and armour sell on their individual stats, so an average price says little about them.
export const UNEVEN_TYPES = ['Primary', 'Secondary', 'Melee', 'Defensive'];

// Stock under this many full loads may well be gone by the time you land. A judgement.
export const THIN_STOCK_LOADS = 10;

// Bazaar deals: everyday items sold in bulk. One summary picks the
// likely ones, which are then checked in batches to go easy on weav3r.dev.
export const DEAL_TYPES = [
  'Alcohol', 'Artifact', 'Booster', 'Candy', 'Drug', 'Energy Drink', 'Enhancer', 'Flower', 'Medical', 'Plushie',
  'Special', 'Supply Pack', 'Temporary',
];
export const DEAL_BATCH = 25;
// Oddly cheap stock up to this share of all units in the game is expected to sell before it matters. The
// same guess as the position limit, since nobody publishes sales volume.
// Who will buy it. Traders count if they traded lately; a flip's item should sell on nearly every day.
// Judgements: on 1 January 2027 traders' third best offer was 98% of average for Xanax, 76% for a Silver Hoodie.
export const BUYER_HOURS = 48;
export const SOLD_WINDOW = 30;
export const MIN_SOLD_DAYS = 27;
export const ODD_STOCK_SHARE = 0.001;
export const MIN_DEAL_PROFIT = 100_000;
// Least profit on the money put in. On 1 January 2027, live bazaars for 36 busy items had six listings that
// cleared $100k, all at 0.2% or less: not worth tying up hundreds of millions for. A judgement.
export const MIN_DEAL_RATE = 0.02;
export const DEAL_FRESH_SECONDS = 15 * 60; // a listing not seen since may have sold. A judgement

// City shop items one player can buy a day. Reported by Torn City Times (January 2021), not checked in game.
export const SHOP_DAY_LIMIT = 100;
export const SHOP_CHECKS = 8; // most shop items to look up live prices for

// The automatic scan skips items where the largest sensible position is worth less than this: not
// worth the download or the trouble. A judgement.
export const MIN_POSITION = 5_000_000;

// What a quick flip needs to be shown: a typical gain after fees, a share of past dips that paid, and a
// limit on the worst one, all measured on trades the rule was not chosen from. Judgements.
export const DIP_RULES = { minGain: 0.03, minWins: 0.7, worstAllowed: -0.15 };

// Most of one item to suggest for a quick flip, however cheap: it has to be resold within days. Torn
// publishes no sales volume, so this is a judgement.
export const QUICK_FLIP_UNITS = 1000;

// Most items to check for a fresh dip each time Today opens. Each costs one request.
export const DIP_CHECKS = 20;

// Categories /user/inventory accepts: Torn's OpenAPI 6.29.2, checked 2026-12-31.
export const INVENTORY_TYPES = [
  'Collectible', 'Clothing', 'Other', 'Tool', 'Melee', 'Defensive', 'Material', 'Car', 'Primary', 'Secondary',
  'Book', 'Special', 'Supply Pack', 'Temporary', 'Enhancer', 'Artifact', 'Flower', 'Booster', 'Medical',
  'Candy', 'Jewelry', 'Alcohol', 'Plushie', 'Drug', 'Energy Drink',
];

// When an owned item is called good to sell: this far above its usual price, and cheaper `wait` days
// later after enough of the past rises that size. Judgements.
export const SELL_RULES = { move: 0.08, wait: 14, minRises: 5, minFell: 0.7 };

// Most owned items to check prices for, dearest stacks first. A new item can cost several requests.
export const ITEM_CHECKS = 40;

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
// TCI hold: Torn's wiki says passive benefits start after 7 days' ownership (wiki.torn.com/wiki/Stock_Market), and
// forum players say the bonus is fixed when you deposit, so the shares can then be sold
// (torn.com/forums.php?p=threads&f=2&t=16378497, 2022). Checked 2027-01-02, not confirmed by Torn.
export const BANK_RULES = { meritStep: 0.05, maxMerits: 10, tciBonus: 0.1, tciHoldDays: 7, depositLimit: 2_000_000_000 };

// The API does not say whether its rates include merits. Trackers put the 90-day base at about 49%
// on 2026-12-31, so a best rate outside this range gets a warning instead of silent trust.
export const EXPECTED_BASE_APR = { low: 0.2, high: 0.65 };

// Extra points paid on Museum Day. Source: Torn City Times, May 2020, and weav3r.dev's museum guide,
// checked 2026-12-31. Assumed to be the same in every year.
export const MUSEUM_DAY_BONUS = 0.1;

// Fraction of sale value. Source: wiki.torn.com/wiki/Stock_Market, checked 2026-12-31.
export const SHARE_SALE_FEE = 0.001;

// With the bank kept full, a better plan is mentioned if it is short by no more than this share of the
// bank limit. A judgement.
export const NEAR_MISS = 0.1;

// A swap must beat holding by this share of the money raised, each year, after its costs. A
// judgement, not a game rule: share prices easily move this much.
export const SWAP_MIN_GAIN = 0.03;

// Selling from a second stock must improve the result by at least this share, or the simpler swap is
// suggested. Smaller differences are well within the error of the prices used.
export const SWAP_EXTRA_SALE_GAIN = 0.1;

// Renting out property. Judgements, not game rules, set on 2 January 2027.
export const RENTAL = {
  types: 6, // dearest kinds of property to compare; the rest rent for too little to matter
  pages: 5, // most pages of 100 listings to read for each kind
  happyFrom: 0.9, happyTo: 1.02, // a similar rental has this share of the happiness, so mostly slightly worse
  least: 5, // similar rentals needed before naming a rent
  perks: ['Airstrip', 'Medical Facility'], // worth paying for beyond happiness, so never assumed
};
