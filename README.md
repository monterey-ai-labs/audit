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

## Run locally

The site is static. Run `python3 -m http.server` and open [localhost:8000](http://localhost:8000). See [AGENTS.md](AGENTS.md) for publishing.

| File | Contents |
|---|---|
| `scan.json` | Every issuer, available figures, flags and missing-data reasons |
| `research.json` | Findings keyed by accession with direct links to the filing lines |
| `filings.json`, `lines.json` | Verified chart filings, notes and ownership amounts |
| `prices.json` | Stock and SPY returns calculated from [Stock Analysis](https://stockanalysis.com) adjusted closes |
| `app.js`, `scan.js`, `format.js` | Chart, search and display helpers |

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
