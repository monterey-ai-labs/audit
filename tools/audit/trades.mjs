// Import saved Stock Analysis tables. Choose issuers and controls before
// comparing returns. Keep the original examples completely out of this test.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { history, windowFor } from './market.mjs'

const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const holds = [5, 10, 20]
const pick = (array) => holds.map((d) => array[d])
const symbol = (row) => row.tickers[0]

export function universe(companies, examples, directory, calendar) {
  const exchanges = new Map(directory.data.map(([cik, , t, exchange]) => [cik + '-' + t, exchange]))
  const known = new Set(examples.map((r) => r.cik))
  const start = calendar[0]
  const end = calendar.at(-22)
  if (!end) throw Error('Need at least 22 trading days')
  const pool = companies.filter((r) => {
    const t = symbol(r)
    return (
      t &&
      /^[A-Z]{1,4}[AB]?$/.test(t) &&
      ['Nasdaq', 'NYSE'].includes(exchanges.get(r.cik + '-' + t)) &&
      ['10-Q', '10-K'].includes(r.form) &&
      r.currency === 'USD' &&
      r.filed >= start &&
      r.filed <= end &&
      !r.missing
    )
  })
  const flagged = pool.filter((r) => r.flags)
  const candidates = flagged.filter((r) => !known.has(r.cik))
  const controls = pool.filter(
    (r) =>
      !known.has(r.cik) &&
      !r.flags &&
      ['liabilities', 'equity', 'earnings', 'flow'].every((key) => Number.isFinite(r[key])),
  )
  return { start, end, candidates, controls, excluded: flagged.length - candidates.length }
}

// One control per event, with replacement. If the closest match fails the
// trading screen or has no prices, drop the pair instead of shopping for another.
export function match(row, controls) {
  return controls
    .filter(
      (c) =>
        c.filed === row.filed &&
        c.form === row.form &&
        row.assets > 0 &&
        c.assets >= row.assets / 2 &&
        c.assets <= row.assets * 2,
    )
    .sort((a, b) => Math.abs(a.assets - row.assets) - Math.abs(b.assets - row.assets) || a.cik - b.cik)[0]
}

export function measure(row, market, stock) {
  const quote = stock.trading.get(row.filed)
  const liquid = !!quote && quote.close >= 5 && quote.volume * quote.close >= 1_000_000
  const series = windowFor(market, stock.prices, row.filed)
  if (!series) return
  return { accession: row.accession, ticker: symbol(row), liquid, returns: pick(series.stock) }
}

export function study(scan, examples, directory, load, mode) {
  const market = load('SPY').prices
  const calendar = [...market.keys()].sort()
  const { start, end, candidates, controls, excluded } = universe(
    scan.companies,
    examples,
    directory,
    calendar,
  )
  if (mode === 'symbols') return candidates.map(symbol)
  const missing = []
  const funds = []
  const windows = {}
  const stocks = []
  const peers = {}
  const wanted = new Set()
  for (const row of candidates) {
    const prices = load(symbol(row))
    if (prices?.fund) {
      funds.push(symbol(row))
      continue
    }
    const trade = prices && measure(row, market, prices)
    if (!trade) {
      missing.push(symbol(row))
      continue
    }
    if (!windows[row.filed]) {
      const s = windowFor(market, market, row.filed)
      windows[row.filed] = { entry: s.dates[0], exits: pick(s.dates), spy: pick(s.market) }
    }
    stocks.push(trade)
    if (!trade.liquid) continue
    const peer = match(row, controls)
    if (!peer) continue
    const t = symbol(peer)
    wanted.add(t)
    if (mode === 'peers') continue
    if (!(t in peers)) {
      const quotes = load(t)
      const pair = quotes && !quotes.fund && measure(peer, market, quotes)
      peers[t] = pair?.liquid ? pair : null
    }
    if (peers[t]) trade.peer = t
  }
  if (mode === 'peers') return [...wanted]
  return {
    asOf: scan.asOf,
    start,
    end,
    through: calendar.at(-1),
    holds,
    excluded,
    missing,
    funds,
    windows,
    stocks,
    peers,
  }
}

if (import.meta.main) {
  const [path, directory, mode = 'build'] = process.argv.slice(2)
  if (!['symbols', 'peers', 'build'].includes(mode)) throw Error('Expected symbols, peers or build')
  const load = (t) => {
    const html = readFileSync(join(path, t.toLowerCase() + '.html'), 'utf8')
    // An empty file records a checked, unavailable history.
    if (html) return history(html, t)
  }
  const result = study(read('scan.json'), read('filings.json'), read(directory), load, mode)
  if (mode !== 'build') console.log(JSON.stringify(result))
  else {
    const { stocks, peers, ...summary } = result
    const list = (rows) => rows.map((r) => JSON.stringify(r)).join(',\n')
    const pairs = Object.entries(peers).map(([t, p]) => JSON.stringify(t) + ':' + JSON.stringify(p))
    writeFileSync(
      'trades.json',
      JSON.stringify(summary).slice(0, -1) +
        ',"stocks":[\n' +
        list(stocks) +
        '\n],"peers":{\n' +
        pairs.join(',\n') +
        '\n}}\n',
    )
    console.log(
      stocks.length,
      'complete,',
      result.missing.length,
      'incomplete,',
      stocks.filter((t) => t.liquid).length,
      'liquid,',
      stocks.filter((t) => t.peer).length,
      'matched',
    )
  }
}
