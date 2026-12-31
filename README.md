# Torn Money

A read-only planning tool for growing net worth in [Torn City](https://www.torn.com).

**Status: early development. There is no app to use yet.**

Planned features:

- **Seasonal backtester**: would buying an item before an event, and selling later, have paid off
  in past years?
- **Price explorer**: daily item prices and circulation, with events overlaid.
- **Stock and bank optimiser**: the best split between stock benefit blocks and the bank.
- **Other opportunities**: museum sets, travel, containers and underpriced listings.

Each one is compared with the return the same cash would earn in the bank or stocks.

## What it will never do

It reads Torn's official API and gives advice. It does not buy, sell, travel or do anything else in
the game.

## Your API key

The app will run entirely in your browser with your own API key, which is sent only to Torn. A
Public key is enough. A Limited key is optional and adds your own cash and holdings.

## History probe

Checks how far back Torn's daily price history goes. Needs Node 20 or later and a Public API key:

```sh
read -rs TORN_API_KEY && export TORN_API_KEY   # paste the key, then press Enter
node tools/probe-history.mjs
unset TORN_API_KEY
```

## Disclaimer

An unofficial fan project, not affiliated with Torn. Past prices do not guarantee future ones.
