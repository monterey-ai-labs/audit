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
| `tools/audit/` | the scripts that read and check the filings |

A filing is flagged when its balance sheet totals differ by more than rounding, or when it reports a profit while operations used more than 1% of assets in cash.

## Check filings yourself

`tools/audit/review.mjs` finds each company’s newest filing and pulls out the numbers and notes. An AI model reviews them, and the script checks every number and quote against the filing. `runner.mjs` and `sandbox.mjs` are how OpenToken runs this on a schedule. They need its own server and database, so they won’t run from here.

```sh
npm install htmlparser2@10 domutils@3
export SEC_USER_AGENT="Your Name you@example.com"   # the SEC asks who is calling
echo '{"seen":[],"limit":3}' > input.json
node tools/audit/review.mjs prepare    # newest filings and the instructions for the model
node tools/audit/review.mjs filings    # what the model reads
node tools/audit/review.mjs verify     # checks the model’s reply, saved as answer.json
```

`market.mjs` turns saved price pages into `prices.json`, and `ownership.mjs` makes `lines.json`.

## Sources

The code is MIT.

- Filing numbers and quotes: company filings on [SEC EDGAR](https://www.sec.gov/edgar).
- Returns: worked out from adjusted closing prices on [Stock Analysis](https://stockanalysis.com).
- `lib/`: [Preact](https://preactjs.com), MIT. The icons in `icons.js` are from [Lucide](https://lucide.dev), ISC.
