# can company filings predict a stock drop?

We look for unusual numbers in company filings, then check whether those stocks fell more than the market.

**[Open it](https://opentoken-projects.vercel.app/audit/)** · **[On OpenToken](https://opentoken2.vercel.app/p/audit)**

Want to change something? Fork it and open a pull request. If it works in the browser, it merges by itself and is live a couple of minutes later. More in [AGENTS.md](AGENTS.md).

This is the chart from the post, with the eight flagged filings behind it. It’s a snapshot from 25 December 2026. The real test is whether the pattern repeats on new filings. A flag often has an ordinary explanation: it isn’t an accusation, and this isn’t investment advice.

## Where things are

Plain JavaScript. No build step.

| | |
|---|---|
| `app.js` | the chart, the flags and the comparison with the market |
| `filings.json` | what each flagged filing reported, with a link to it |
| `prices.json` | how each stock and an S&P 500 fund moved over the next 20 trading days |
| `lines.json` | the line in a filing that explains a gap in its balance sheet |

A filing is flagged when its balance sheet totals differ by more than rounding, or when it reports a profit while operations used more than 1% of assets in cash.

## Sources

The code is MIT.

- Filing numbers and quotes: company filings on [SEC EDGAR](https://www.sec.gov/edgar).
- Returns: worked out from adjusted closing prices on [Stock Analysis](https://stockanalysis.com).
- `lib/`: [Preact](https://preactjs.com), MIT. The icons in `icons.js` are from [Lucide](https://lucide.dev), ISC.
