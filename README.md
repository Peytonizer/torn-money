# Torn Money

A read-only planning tool for growing net worth in [Torn City](https://www.torn.com).

**Use it at <https://torn.noradz.io/>**

## What it does

- **Today**: one short, ordered list of what to do next, and what you are holding to sell.
- **Buy**
  - *Bargains*: listings cheap enough to buy and sell again today, including any below what a city shop pays.
  - *Shops*: things city shops sell for less than players pay.
  - *Dips*: items that have just dropped, and have usually recovered within two weeks.
  - *Seasonal*: what to buy around an event and sell later, checked against every event in the background. You can
    also test any item, or scan a whole category, to see if it would have beaten leaving the money in the bank.
  - *Boxes*: whether boxes and packs are worth opening.
- **Sell**
  - *My items*: which of your items are unusually dear now, and which are better held.
  - *My bazaar*: whether your prices need changing.
  - *Trades*: what you bought and sold, your real profit, and how long things take to sell for you.
- **Travel**
  - *Flights*: what each flight could earn, the chance of stock when you land, when to leave, and what to list the
    goods at.
  - *Xanax*: the cheapest country and the best time to leave.
  - *Museum sets*: whether plushie, flower and artefact sets are worth more as points than they cost, and whether
    stocking up for Museum Day has paid off.
  - *Upgrades*: what carrying more or flying faster would earn you, and how long it takes to pay back.
- **Progress**
  - *Net worth*: how it has grown, where it could be at the end of 2027, and what a target would take. Also what
    each of your bank, stocks, flips, trips, rentals and wage is earning.
  - *Stocks and bank*: the split between stock blocks and the bank that earns the most in a year, whether another
    bank merit or the TCI block is worth it, and whether to sell a block for a better one. Also how to make your next
    deposit: how long for, and whether to buy TCI just while you make it.
  - *Rentals*: whether buying a property to rent out could beat the bank, and how much of the year it must be let.
  - *Points*: whether to use, hold or sell them, going by up to eight years of prices.
  - *Jobs*: what your company is worth to you a day against another one, and who is hiring.
  - *Merits*: honours and medals you are close to, ones player guides call easy, and ones tied to a date.
  - *Spend merits*: how far bank interest can go once you have set the merits you want to keep, and what it earns.
  - *Education*: which course to take next for money, working stats, battle or a company, with every step to it.
  - *Battle stats*: where your own stats could be by the end of the year, and when you might reach a target.
- **Any item**: tap its name, or use the search box, to see where to sell it, who buys it, how often it sells, and up
  to 15 years of daily prices with events marked.

It only reads: Torn's official API, plus two player-run sites listed below. It never buys, sells, travels or does anything else in the game.

## Getting started

1. In Torn, open Settings, then API Keys, and create a **Public** key.
2. Paste it into the app's Settings page.
3. Open **Today** and leave the app open while it does the first check. If you close it, it carries on
   next time.

On a phone, add the site to your home screen first, then add your key there and choose to remember it:
the home screen app keeps its own key and data, separate from the browser.

The seasonal flip test uses the "Return to beat" in Settings. Today, Dips and Seasonal work their own out.

A Public key is enough. To load your cash, bank merits and shares automatically, use a Limited key,
or a custom key that includes the user selections `money`, `stocks`, `merits`, `job` and `jobpoints`.
The Net worth page also uses `basic`, `networth` and `personalstats`. With a Public key it still shows
your daily history, but not today's figure or the breakdown. My items works with a Public key, or a custom
key with `inventory` and `display`. Merits needs a Minimal key or higher, or a custom key with `honors`,
`medals`, `merits` and `personalstats`. The bazaar check needs a Limited key, or a custom key with `bazaar` and `basic`. Battle stats needs a Limited key, or a custom key with `basic`, `battlestats` and
`personalstats`.

### Your key

The app runs entirely in your browser. Your key is sent only to `api.torn.com`, in a request header
rather than a web address. It is forgotten when you close the tab unless you choose to remember it.

Three player-run sources supply data Torn's API does not: [YATA](https://yata.yt) for foreign stock and
[weav3r.dev](https://weav3r.dev) for bazaar listings, and
[russianrob's feed](https://github.com/russianrob/torn-foreign-restock) on GitHub for restock habits. They never receive your key or anything about your
account. Like any site, they can see your internet address, and weav3r.dev sees which items are checked.

## How to read the results

- Each past year is scored using buy and sell dates chosen from the *other* years, so the results
  are not picked with hindsight.
- "Better than other times of year" compares the trade with the same trade made in other seasons.
  This separates a seasonal effect from an item that simply keeps rising.
- "Evidence" is a rule of thumb, not a probability. Items found by scanning are capped at Moderate,
  because testing hundreds of items always turns up some lucky ones.
- Today is stricter than a manual scan: at least six years, a typical extra gain of 5% or more, and no
  year worse than a 10% loss. Some of what it lists will still be luck.
- Quick flips use the last three years. The rule for each item is chosen on the older half and scored on
  the newer half. It buys the day after a drop, so one odd daily average cannot look like a bargain. In
  a simulation, about 1 in 40 items with purely random prices still passed.
- Torn does not publish sales volume. The largest suggested position is an assumption you can change.
- Today's sale fee is applied to every past year.
- Event dates follow the 2026 calendar's pattern in earlier years, so they may be a few days out.

## How the stock and bank plan works

- Stock requirements, payouts, prices and bank rates come live from Torn.
- Torn does not publish some rules, so these come from the wiki and player guides: each extra block
  costs twice the last, each bank merit adds 5% of the listed rate, TCI multiplies the result by 1.1,
  and deposits stop at $2b, or $3b for employees of a 10-star oil rig.
- Payouts with no market price, such as energy, count for nothing until you enter your own value.
- By default the bank is filled first and shares are bought with what is left. You can turn that off on the
  Stocks and bank page.
- Sales are suggested from one or two stocks at most, and only when the swap earns back its costs within
  a year and is still at least 3% ahead. Perk stocks and unvalued payouts are never suggested.
- Share price changes are not predicted.

### Your next deposit

- Players report that the TCI bonus needs 7 days' ownership and is fixed when you deposit, so the shares can then be sold.
  Torn does not confirm this, so check the rate it shows before you deposit.
- TCI cannot be sold until you have deposited, so its cost may leave you less to bank. The plan counts that, the sale
  fee, any waiting, and what leftover money could earn elsewhere. It does not predict TCI's price, but says how far it
  could fall before you lose out.

## How earnings, points and jobs are judged

- **What's making you money** uses your running deposit, today's stock payouts, rents, the wage you enter, and the last
  90 days of your trade log. Unsold stock counts as cash tied up. Flips and trips get a yearly return only after 10
  sales over 30 days.
- **Points** are tested over past stretches that do not overlap, against what your money could earn today. Refills cost
  30 points, according to the Torn wiki.
- **Jobs**: Torn does not share wages, so you enter them. Only perks that pay cash, points or an item are priced, plus
  an oil rig's bank perks. You can enter your own value for the rest.

## How upgrades, merits and courses are judged

- **Selling to city shops**: a listing below a shop's price is shown if it makes at least $25,000. No limit on selling to
  shops was found, but that is not confirmed.
- **Travel upgrades** compare your best trip per hour with and without the upgrade, at today's shelves and average
  prices. What each adds comes from the Torn Travel Handbook. Shares count as money tied up, not spent.
- **Merits**: each level costs one more than the last. Only bank interest is given a value, as it is the only upgrade that
  pays cash. You say which others you want. Reset costs come from the Torn wiki.
- **Courses** come live from Torn. It gives no dollar value for their effects, so they are grouped by what they do and
  listed soonest first. Working stats are ranked by how many you gain a day. Times allow for your Education Length
  merits and a WSU block, but not a teaching job.

These need a Limited key, or a custom key that also has the user selections `education`, `merits`, `stocks` and `money`.

## How the net worth estimate works

- It starts from Torn's figure and adds bank interest, stock payouts and any other daily profit you enter.
- Money is reinvested using the stock and bank plan above, now and each time a deposit ends.
- Prices, payouts and bank rates are held at today's values, so it is a guide, not a forecast of the market.
- Torn does not say whether net worth includes a deposit's profit before it ends. The app works it out by
  comparing Torn's bank figure with your deposit.

## How Rentals decides

- Sale and rental listings come live from Torn, for the six dearest kinds of property.
- The likely rent is the third lowest asked for a similar or slightly worse property, and needs at least five.
  These are asking rents, not agreed ones.
- Nobody publishes how long properties sit empty, so it works out how much of the year one must be let instead.
- Tenants pay upkeep, according to the Torn wiki. The owner is assumed to pay it while the property is empty.
- Fees on rent or on selling are not included, because no source was found for any.

## How My items decides

- "Good to sell now" means at least 8% above the item's median price over the last 30 days, and cheaper two
  weeks later after at least 70% of past rises that size. It needs five or more of those in three years.
- In a simulation, about 1% of items with purely random prices passed.
- Equipped, faction-owned and untradeable items are left out, as is anything already listed for sale.
- Weapons and armour are listed but not judged, because their price depends on their stats.

## How Merits decides

- Progress and the number of players holding each award come live from Torn. Some awards have no progress.
- "Nearly there" means at least 50% done.
- "At your pace" uses your last 60 days of the matching Torn stat. The stat must agree with the award's own
  progress to within 3%, or no estimate is shown. Awards with no matching stat have none either.
- Costs use average prices for what is left. An energy refill is counted as 30 points, from the Torn wiki.
- "Easy, say players" counts mentions in five player guides, checked on 1 January 2027. Two were only seen in
  part, and some are years old. The list is in `data/merit-guides.json`.
- Awards from Torn's old crime system are kept apart, because they may no longer be possible.

## How the battle stats estimate works

- It samples Torn's own records every four weeks for about three years, and carries your past growth forward.
- Four ways of doing that compete: your pace over 12 weeks, six months or a year, and your percentage growth.
  The best is picked on older records and scored on newer ones, looking six months ahead.
- It only knows past gains. New gyms, happy jumps, perks or time off will change the result.

## How the to-do list and trades work

- Jobs that need no money come first, then things that can pay back today, then ones that take days. Within each,
  the biggest profit leads. Cash is only counted once, so later moves may say how much more they need.
- A bazaar price is only flagged if it is over 0.5% above the competition, or 3% below what you could ask. You are
  never told to ask more than the average.
- Trades are logged by you and kept only in your browser. Torn can supply sales itself, but only to a Full access
  key, which is more access than this app should have. Clearing your data removes the log.

## How travel and deals work

- Trips are ranked on live selling prices, or Torn's average where that is lower. You list $1 under the competition.
  Up to three sellers with a small stock, at least 5% below both the average and the next seller, are ignored,
  because they should sell first. Small means under 0.1% of all units in the game, which is a guess.
- If a city shop pays within 1% of what listing would leave you, the app says to sell to the shop instead. It pays
  at once with no fee. Bearer Bonds are an example: they have no use, so no player has a reason to beat the shop.

- Flight times and carry limits come from player guides. Real flights vary by about 3%.
- Shelves sell out, stay empty for a fairly fixed wait, then refill. The app plays that forward from the
  current stock, each shelf's selling speed and its usual wait, 200 times with varied luck.
- The settings were chosen on 20-26 December 2026 and checked on 26-31 December, for plushies, flowers and
  drugs. With standard, airstrip and private flights, stock was there 87-90% of the time when it said to
  leave now. When it said to wait, waiting found stock 63-87% of the time, against 22-42% for leaving at once.
- About a third of landings in that check could not be scored, because the feed had no reading then.
- Forecasts beat each shelf's own average up to about three hours ahead, and not beyond. Later landings are
  marked as rough, and waits longer than three hours are not suggested.
- Many shelves have no forecast at a given moment, and are shown that way.
- **Find bargains** gets every item's lowest bazaar price in one request, then looks closely at up to 25 that
  could leave a profit. weav3r.dev limits how much it will answer, so if it refuses, the app waits a minute
  and tries once more.
- Torn does not publish how many of an item sell. Instead, a quick flip is only recommended if traders who list
  prices on weav3r.dev, and traded in the last two days, would pay at least what it cost you. The app uses the
  third best offer, as the top ones can be mistakes. Others are still shown, marked in red.
- Flips held for days need an item that sold on at least 27 of the last 30 days. Torn leaves the price blank on
  days when nothing sold.
- An underpriced bazaar listing is only shown if you could buy it, and everything cheaper, then list $1 under
  the next seller for at least 2% and $100,000 profit. The listing price never goes above Torn's average or the
  cheapest item market listing. On 1 January 2027, none of 36 busy items passed at that moment,
  so expect these to be occasional.
- City shop profits use live shop prices and stock. The limit of 100 shop items a day comes from a 2021 player
  article and has not been checked in the game.
- Bazaar sales have no fee, according to players. On 31 December 2026, 38 common items out of 38 paid more
  in a bazaar than on the item market after its 5% fee. Each item's page checks this live.
- Box values are averages from Torn's published odds. Weapon and armour caches are left out, because
  their contents sell on individual bonuses.

## Running it locally

ES modules need a web server, but there is nothing to install or build:

```sh
python3 -m http.server 8000   # then open http://localhost:8000
node --test                   # needs Node 20 or later
```

Every push to `main` runs the tests and deploys to GitHub Pages.

`tools/probe-history.mjs` reports how far back Torn's price history goes. It reads a Public key from
the `TORN_API_KEY` environment variable.

## Disclaimer

An unofficial fan project, not affiliated with Torn. Past prices do not guarantee future ones.
