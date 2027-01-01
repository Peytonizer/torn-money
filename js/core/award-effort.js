// How long an award would take at the user's own pace, and what it would cost to buy outright.

const number = '([\\d,]+)';
const DAY = 86400;
const places = { Argentina: 'argtravel', Mexico: 'mextravel', 'the United Arab Emirates': 'uaetravel', Hawaii: 'hawtravel', Japan: 'japtravel', 'the United Kingdom': 'uktravel', 'South Africa': 'satravel', Switzerland: 'switravel', China: 'chitravel', Canada: 'cantravel', 'Cayman Islands': 'caytravel' };
const drugs = { Cannabis: 'cantaken', Ecstasy: 'exttaken', Ketamine: 'kettaken', LSD: 'lsdtaken', Opium: 'opitaken', PCP: 'pcptaken', Shrooms: 'shrtaken', Speed: 'spetaken', Vicodin: 'victaken', Xanax: 'xantaken' };
const weapons = { mechanical: 'mechanicalhits', 'heavy artillery': 'heavyhits', clubbing: 'clubbinghits', temporary: 'temphits', 'machine guns': 'machinehits', pistols: 'pistolhits', rifles: 'riflehits', shotguns: 'shotgunhits', SMGs: 'smghits', piercing: 'piercinghits', slashing: 'slashinghits', 'fists or kick': 'h2hhits' };
const ammo = { 'Hollow Point': 'hollowammoused', Piercing: 'piercingammoused', Incendiary: 'incendiaryammoused', Tracer: 'tracerammoused' };
const skills = { hunting: 'huntingskill', racing: 'racingskill', 'Search for Cash': 'searchforcashskill', 'Card Skimming': 'cardskimmingskill' };

// Award wording to Torn's personal stat names (OpenAPI 6.29.2, checked 2027-01-01). A wrong match is caught
// later: the stat must agree with the award's own progress before it is used.
const RULES = [
  [`^Win ${number} attacks$`, 'attackswon'], [`^Win ${number} defends$`, 'defendswon'],
  [`^Make ${number} stealthed attacks`, 'attacksstealthed'], [`^Achieve ${number} critical hits`, 'attackcriticalhits'],
  [`^Achieve ${number} one hit kills`, 'onehitkills'], [`^Achieve ${number} hits$`, 'attackhits'],
  [`^Fire ${number} rounds$`, 'roundsfired'], [`^Use ${number} rounds of special`, 'specialammoused'],
  [`^Assist in ${number} attacks`, 'attacksassisted'], [`^Deal over ${number} total damage`, 'attackdamage'],
  [`^Win ${number} unarmored`, 'unarmoredwon'], [`^Collect ${number} bounties`, 'bountiescollected'],
  [`^Earn \\$${number} from bounty`, 'totalbountyreward'], [`^Defeat ${number} people while abroad`, 'attackswonabroad'],
  [`^Go to hospital ${number}`, 'hospital'], [`^Use ${number} medical items`, 'medicalitemsused'],
  [`^Fill ${number} empty blood bags`, 'bloodwithdrawn'], [`^Revive ${number} people$`, 'revives'],
  [`^Go to jail ${number}`, 'jailed'], [`^Bust ${number} people`, 'peoplebusted'], [`^Make ${number} bails`, 'peoplebought'],
  [`^Find ${number} items in the dump`, 'dumpfinds'], [`^Find ${number} items in the city`, 'cityfinds'],
  [`^Trash ${number} items`, 'itemsdumped'], [`^Drink ${number} bottles of alcohol`, 'alcoholused'],
  [`^Eat ${number} bags of candy`, 'candyused'], [`^Drink ${number} cans of energy`, 'energydrinkused'],
  [`^Read ${number} books`, 'booksread'], [`^Import ${number} items`, 'itemsboughtabroad'],
  [`^Win ${number} auctions`, 'auctionswon'], [`^Have ${number} customers buy from your bazaar`, 'bazaarcustomers'],
  [`^Refill your energy bar ${number}`, 'refills'], [`^Refill your nerve bar ${number}`, 'nerverefills'],
  [`^Refill your casino tokens ${number}`, 'tokenrefills'], [`^Use ${number} job points`, 'jobpointsused'],
  [`^Code ${number} viruses`, 'virusescoded'], [`^Win ${number} races$`, 'raceswon'], [`^Earn ${number} racing points`, 'racingpointsearned'],
  [`^Complete ${number} contracts`, 'contractscompleted'], [`^Earn ${number} mission credits`, 'missioncreditsearned'],
  [`^Receive ${number} stock payouts`, 'stockpayouts'], [`^Sell ${number} points`, 'pointssold'],
  [`^Participate in ${number} organized crimes`, 'organizedcrimes'], [`^Commit ${number} criminal offenses`, 'criminaloffenses'],
  [`^Achieve ${number} total awards`, 'awards'], [`^Achieve ${number} hours of activity`, 'timeplayed'],
  [`^Travel ${number} times`, 'traveltimes'], [`^Spend ${number} days in the air`, 'timespenttraveling'],
  [`^Attain ${number} total stats`, 'totalstats'], [`^Attain ${number} manual labor`, 'manuallabor'],
].map(([pattern, stat]) => [new RegExp(pattern), () => stat]).concat([
  [new RegExp(`^(?:Gain|Attain) ${number} (strength|defense|speed|dexterity|endurance|intelligence)$`), (match) => match[2]],
  [new RegExp(`^Travel to (.+) ${number} times`), (match) => places[match[1]]],
  [new RegExp(`^Use ${number} (\\w+)$`), (match) => drugs[match[2]]],
  [new RegExp(`^Use ${number} (.+) rounds$`), (match) => ammo[match[2]]],
  [new RegExp(`^Achieve ${number} finishing hits with (.+?)(?: weapons)?$`), (match) => weapons[match[2]]],
  [/^Achieve a skill level of 100 in (.+)$/, (match) => skills[match[1]] ?? `${match[1].toLowerCase()}skill`],
  [new RegExp(`^Achieve ${number} skill in (hunting)$`), (match) => skills[match[2]]],
]);

/** The personal stat an award counts, or null if its wording is not recognised. */
export function awardStat(description) {
  for (const [pattern, stat] of RULES) {
    const match = description.match(pattern);
    if (match) return stat(match) ?? null;
  }
  return null;
}

// Torn counts some times in seconds where the award counts hours or days.
const SCALES = [1, 1 / 3600, 1 / DAY];

/**
 * Days to finish at the pace of the last `days`, or null if there is no honest answer: no recent
 * progress, or a stat that does not match the award's own count.
 */
export function daysToGo({ progress, before, recent, days }) {
  if (!progress || before == null || recent == null || !recent) return null;
  // Yesterday's record lags a little behind live progress, but should be close.
  const scale = SCALES.find((value) => Math.abs(recent * value - progress.current) <= Math.max(1, progress.current * 0.03));
  const pace = scale && ((recent - before) * scale) / days;
  return pace > 0 ? Math.max(1, Math.ceil((progress.target - progress.current) / pace)) : null;
}

/** What is left to buy, or null if the award cannot simply be bought. */
export function awardCost({ description, progress }, { items, pointPrice, refillPoints }) {
  const left = progress ? progress.target - progress.current : null;
  const priced = items.filter((item) => item.marketPrice > 0);
  const cheapest = (type) => priced.filter((item) => !type || item.type === type).reduce((a, b) => (!a || b.marketPrice < a.marketPrice ? b : a), null);
  const buy = (item) => item && left !== null && { cost: left * item.marketPrice, how: `${left.toLocaleString('en-AU')} ${item.name}` };
  if (/^Donate a total of \$/.test(description)) return left === null ? null : { cost: left, how: 'Donate at the church' };
  if (/^Trash /.test(description)) return buy(cheapest()) || null;
  if (/^Drink .* bottles of alcohol/.test(description)) return buy(cheapest('Alcohol')) || null;
  if (/^Eat .* bags of candy/.test(description)) return buy(cheapest('Candy')) || null;
  if (/^Drink .* cans of energy/.test(description)) return buy(cheapest('Energy Drink')) || null;
  if (/^Refill your energy bar/.test(description)) return left !== null && pointPrice ? { cost: left * refillPoints * pointPrice, how: `${left.toLocaleString('en-AU')} refills with points` } : null;
  const drug = description.match(/^Use [\d,]+ (\w+)$/)?.[1];
  if (drug && drugs[drug]) return buy(priced.find((item) => item.name === drug)) || null;
  return null;
}
