# Can company filings predict a stock drop?

Search the SEC ticker lists for figures that look inconsistent, check what the filings say and compare 20 selected stocks with the S&P 500 after they filed.

**[Open it](https://opentoken-projects.vercel.app/audit/)** · **[On OpenToken](https://opentoken2.vercel.app/p/audit)**

The December 26, 2026 snapshot covers 7,941 issuers in the SEC [exchange directory](https://www.sec.gov/files/company_tickers_exchange.json) and [company ticker list](https://www.sec.gov/files/company_tickers.json). We count each SEC identifier (CIK) once. Coverage includes some foreign issuers and OTC listings and is limited to SEC tickers. Search by any share class, company name or CIK. The separate **Other SEC filers** view includes comparable reports from the archive outside the two ticker lists. A filing alone is insufficient to establish public trading status. The missing data filter shows why a comparison was unavailable.

Of those 7,941 issuers, 6,038 had comparable data and 1,083 triggered a check. We reviewed all nine conflicts in the tagged totals. Five involved cash tags attached to other amounts or dates, three had a $1 difference between printed totals and [Oyocar](https://www.sec.gov/Archives/edgar/data/1994582/000147793226004301/oyo_10q.htm#fid_661) showed negative $26 in cash while [its note](https://www.sec.gov/Archives/edgar/data/1994582/000147793226004301/oyo_10q.htm#fid_160) said the bank balance was zero. The other-filers view contains 854 additional issuers with comparable data.

## What a flag means

A flag is a reason to read the filing. It does not establish wrongdoing or predict a price move. The site offers no investment advice.

- **Conflicts** include cash above assets, current balances above their totals, negative assets, liabilities or cash, and unequal reported balance sheet totals. A note can carry a misleading tag. For example, [SUIC’s insurance limit](https://www.sec.gov/Archives/edgar/data/1394108/000147793226007378/suic_10q.htm#fid_01729) carried a cash tag. Its [balance sheet](https://www.sec.gov/Archives/edgar/data/1394108/000147793226007378/suic_10q.htm#fid_01307) shows $8,785 in cash.
- **Balance gaps** arise when assets minus liabilities and equity differ from zero beyond estimated rounding. A separately reported claim or an alternative equity tag can reconcile the amount. The scan shows exact matches separately from line-by-line reviews.
- **Profit vs. cash** means positive earnings with operating cash use above 1% of positive assets. Timing, seasonality, trading activity and noncash gains can all cause this. A repeat requires the same test to pass in a separate prior filing with the same form family, currency and accounting standard, and both dates 350–380 days earlier.

One issuer can trigger multiple checks. The scan uses the latest period with assets from a 10-Q, 10-K, 20-F or 40-F, including amendments, filed in the last year. If none is available, we use a 6-K with tagged assets. It uses standard US GAAP or IFRS company-wide tags in [SEC Company Facts](https://www.sec.gov/search-filings/edgar-application-programming-interfaces). Values must match on accession, form, filing date, period end and currency. Conflicting duplicates are withheld. For statements in multiple currencies we use the column with the most available measures, preferring USD on a tie. We never mix currencies. For earnings and operating cash flow we take the longest common period, usually year to date. For equity we prefer the total including noncontrolling interests. The bulk data omits reporting precision, so the three-number test allows 1.5 times the largest power of ten shared by all three whole amounts. The detailed filing verifier uses the decimals in the source document.

## Stock returns

The original eight stocks remain available alongside twelve more examples. The additions include eight reconciled ownership gaps and four profit/cash divergences. The chart uses the first close after filing as day zero, followed by 20 trading days. Each stock must have an adjusted close on every matching SPY date. Returns are equally weighted. The chart covers a selected historical sample with known outcomes, including resolved flags. It cannot establish how all flagged issuers perform.

## Did the flags help a trade?

[Open the trade test](https://opentoken-projects.vercel.app/audit/#trade-test) to compare buying or shorting flagged stocks, with or without a hedge, against SPY. The new sample excludes the 20 stocks already on the chart. The selected examples are available separately.

We used the [SEC exchange directory](https://www.sec.gov/files/company_tickers_exchange.json) at the scan date. Each company's first symbol must be on the NYSE or Nasdaq, with one to four letters or five ending in A or B. The snapshot must contain a USD 10-Q or 10-K filed from October 15 to November 24, 2026, the range covered by our [SPY history](https://stockanalysis.com/etf/spy/history/) through December 24. That left 757 candidates outside the chart. We excluded 20 instruments that Stock Analysis classified as exchange-traded funds and 246 without complete stock histories. Of the 491 remaining stocks, 308 passed the default trading screen.

Shorting all 308 stocks returned an average 2.61% over 20 trading days, below the 3.13% for shorting SPY over the same windows. The [repeat outflow group](https://opentoken-projects.vercel.app/audit/?flag=repeat#trade-test) stood out among the default filters. Shorting those 35 stocks averaged 7.12% versus 2.92% for shorting SPY. Shorting for 10 trading days returned 7.02% on average, with a worst loss of 11.98% versus 18.63% for 20 days. Both holds had 26 profitable shorts. Those numbers include the assumed trading cost and exclude stock borrowing fees.

This subgroup was picked after comparing outcomes. It needs a fresh test. The nine October filings in that group did slightly worse on average as 20-day shorts than shorting SPY. The other 26 filed in November.

The main test enters at the first trading close after filing and holds for 20 trading days. The 5- and 10-day views use the same companies. Every stock must have adjusted closing prices on all 21 SPY dates, including entry. The default screen requires a filing-day close of at least $5 and close times volume of at least $1 million. Remove that filter to see how sensitive results are to thinly traded stocks.

- Each trade has equal weight. The default cost is 0.20% of the initial amount for entering and exiting combined. The passive SPY comparison is gross. A short reverses the adjusted return before costs. Each hedge puts half the amount in the stock and half in the opposite position in SPY. The selected cost applies to both halves.
- For each qualifying stock we take the unflagged issuer closest in total assets with the same filing date and form, within half to twice its size. The comparison needs liabilities, equity, earnings and operating cash flow. Ties go to the lower CIK. The issuer can be reused. If the chosen stock fails the price or trading screen, we omit that pair. The comparison does not control for industry.
- These are average results per filing. Dates overlap, so the returns cannot be compounded into an account balance. Listings and filings are from a later snapshot. Delistings, missing prices, share availability, borrowing costs, margin calls and taxes can change the result. Comparing several filters in one filing season can easily produce a lucky winner.

To repeat the calculation with Node 24, install the dependencies under **Check individual filings**. Save matching [Stock Analysis](https://stockanalysis.com/) history tables in a local folder, starting with `spy.html`. Use the same SEC directory as the scan. The first two commands list the stock symbols needed at each stage. Save each history as a lowercase ticker followed by `.html` before proceeding. An empty file records a confirmed unavailable table. Missing files and invalid columns stop the import.

```sh
node tools/audit/trades.mjs .local/events .local/tickers.json symbols
node tools/audit/trades.mjs .local/events .local/tickers.json peers
node tools/audit/trades.mjs .local/events .local/tickers.json build
node --test tools/audit/trades.test.mjs
```

The historical tables roll forward. The checked-in `trades.json` stores the dated windows, exclusions and derived returns needed by the page. Rebuild it together with the filing snapshot.

## Run locally

The site is static. Run `python3 -m http.server` and open [localhost:8000](http://localhost:8000). See [AGENTS.md](AGENTS.md) for publishing.

| File | Contents |
|---|---|
| `scan.json` | Every issuer, available figures, flags and missing-data reasons |
| `research.json` | Findings keyed by accession with direct links to the filing lines |
| `filings.json`, `lines.json` | Verified chart filings, notes and ownership amounts |
| `prices.json` | Stock and SPY returns calculated from [Stock Analysis](https://stockanalysis.com) adjusted closes |
| `trades.json` | Historical returns, matching SPY windows and unflagged comparisons |
| `app.js`, `scan.js`, `format.js` | Chart, search and display helpers |
| `trades.js`, `trade-math.js` | Trade test controls and calculations |

## Refresh the scan

Use Python 3.10+ and the SEC's nightly archive. Keep all three downloads from the same day. The SEC replaces these files over time. The date argument sets the cutoff and cannot recreate a past archive.

```sh
export SEC_USER_AGENT="Your Name you@example.com"
mkdir -p .local
curl -fSL -A "$SEC_USER_AGENT" https://www.sec.gov/files/company_tickers_exchange.json -o .local/tickers.json
curl -fSL -A "$SEC_USER_AGENT" https://www.sec.gov/files/company_tickers.json -o .local/listings.json
curl -fSL -A "$SEC_USER_AGENT" https://www.sec.gov/Archives/edgar/daily-index/xbrl/companyfacts.zip -o .local/companyfacts.zip
python3 tools/audit/scan.py .local/tickers.json .local/listings.json .local/companyfacts.zip "$(date +%F)"
python3 -m unittest discover -s tools/audit
```

Keep historical notes and returns tied to their original accession. When a new filing supersedes an old one, review any new flags before adding commentary.

## Check individual filings

`tools/audit/review.mjs` finds a company’s newest filing and pulls out the numbers and notes. The verifier checks each number and quote against the filing. The scheduled OpenToken worker in `runner.mjs` and `sandbox.mjs` depends on its server and database.

```sh
npm install --prefix . --no-save htmlparser2@10 domutils@3
export SEC_USER_AGENT="Your Name you@example.com"
echo '{"seen":[],"limit":3}' > input.json
node tools/audit/review.mjs prepare
node tools/audit/review.mjs filings
node tools/audit/review.mjs verify  # checks the review saved as answer.json
```

`market.mjs` imports saved historical price pages. `ownership.mjs` checks eligible ownership lines against the SEC data. BlackRock lists its $3.85 billion outside stake specifically under [consolidated investment products](https://www.sec.gov/Archives/edgar/data/2012383/000119312526447043/blk-20260930.htm#F_2bdf721d-e0fb-4e92-86df-47fc4c4a294a). That amount was checked on the balance sheet itself because it is absent from company-wide facts.

Code is MIT. [Preact](https://preactjs.com) is MIT and [Lucide](https://lucide.dev) icons are ISC.
