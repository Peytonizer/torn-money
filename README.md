# Torn Money

A read-only planning tool for growing net worth in [Torn City](https://www.torn.com).

**Use it at <https://peytonizer.github.io/torn-money/>**

## What it does

- **Seasonal flips**: would buying an item around an event, and selling later, have beaten leaving
  the money in the bank? Test one item, or scan a whole category for ideas.
- **Prices**: up to 15 years of daily prices and circulation for any tradeable item, with events
  marked.

Planned: a stock and bank optimiser, museum sets, containers, travel and underpriced listings.

It only reads Torn's official API. It never buys, sells, travels or does anything else in the game.

## Getting started

1. In Torn, open Settings, then API Keys, and create a **Public** key.
2. Paste it into the app's Settings page.
3. On the same page, set the yearly return your own bank pays. Flips are judged against it.

### Your key

The app runs entirely in your browser. Your key is sent only to `api.torn.com`, in a request header
rather than a web address. It is forgotten when you close the tab unless you choose to remember it.

## How to read the results

- Each past year is scored using buy and sell dates chosen from the *other* years, so the results
  are not picked with hindsight.
- "Better than other times of year" compares the trade with the same trade made in other seasons.
  This separates a seasonal effect from an item that simply keeps rising.
- "Evidence" is a rule of thumb, not a probability. Items found by scanning are capped at Moderate,
  because testing hundreds of items always turns up some lucky ones.
- Torn does not publish sales volume. The largest suggested position is an assumption you can change.
- Today's sale fee is applied to every past year.
- Event dates follow the 2026 calendar's pattern in earlier years, so they may be a few days out.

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
