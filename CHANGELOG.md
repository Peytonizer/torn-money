# Changelog

## 0.2.0 (31 December 2026)

- Stocks and bank page: best split of new cash, bank terms with merits and TCI, the value of the
  next bank merit, and the return on every stock block.
- A Limited or custom key can fill in cash, bank merits and shares. A Public key still works.
- The bank rate can be saved as the return that seasonal flips must beat.
- Stock payouts are read from Torn's own text rather than a stored list, so changes are picked up.

## 0.1.0 (31 December 2026)

First usable release.

- Seasonal backtester with out-of-sample scoring, a comparison against other times of year, and
  category scans.
- Price explorer with events marked and a year-by-year table.
- Settings for the API key, the return to beat, sale fees, years tested and position size.
- Prices are cached in the browser, and requests stay under Torn's limit.
- GitHub Pages deployment that runs the tests first.
- Project scaffold, and a probe that reports how far back Torn's item price history goes.
