import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { history } from './market.mjs'
import { universe, match, measure, study } from './trades.mjs'
import { compare, eventsFor } from '../../trade-math.js'

const calendar = Array.from({ length: 23 }, (_, i) => '2026-10-' + String(i + 1).padStart(2, '0'))
const market = new Map(calendar.map((d) => [d, 100]))
const flagged = {
  ticker: 'AAA',
  tickers: ['AAA'],
  cik: 1,
  accession: 'a',
  filed: calendar[0],
  form: '10-Q',
  currency: 'USD',
  assets: 100,
  flags: ['gap'],
}
const clean = {
  tickers: ['BBB'],
  cik: 2,
  accession: 'b',
  filed: calendar[0],
  form: '10-Q',
  currency: 'USD',
  assets: 120,
  liabilities: 100,
  equity: 20,
  earnings: 1,
  flow: 2,
}
const directory = {
  data: [
    [1, 'A', 'AAA', 'NYSE'],
    [2, 'B', 'BBB', 'Nasdaq'],
  ],
}
const bars = (close = 5, volume = 200000) => ({
  trading: new Map([
    [calendar[0], { close, volume }],
    [calendar[1], { close: 101, volume: 1000000 }],
  ]),
  prices: new Map(calendar.map((d, i) => [d, 99 + i])),
})

test('read unadjusted close and volume separately from adjusted close', () => {
  const cells = (values, k) =>
    '<tr>' + values.map((v) => '<' + k + '>' + v + '</' + k + '>').join('') + '</tr>'
  const html =
    '<title>Example (AAA)</title><table>' +
    cells(['Date', 'Open', 'High', 'Low', 'Close', 'Adj. Close', 'Change', 'Volume'], 'th') +
    cells(['Oct 1, 2026', '-', '-', '-', '5.00', '4.50', '-', '200,000'], 'td') +
    '</table>'
  const s = history(html, 'AAA')
  assert.equal(s.prices.get(calendar[0]), 4.5)
  assert.deepEqual(s.trading.get(calendar[0]), { close: 5, volume: 200000 })
  assert.throws(() => history(html, 'BBB'))
})

test('exclude histories redirected to exchange-traded funds', () => {
  const quote = history(
    '<title>AAA example</title><link rel="canonical" href="https://stockanalysis.com/etf/aaa/history/"><table><tr><th>Date</th><th></th><th></th><th></th><th>Close</th><th>Adj. Close</th></tr></table>',
    'AAA',
  )
  assert(quote.fund)
  const result = study({ companies: [flagged] }, [], directory, (t) =>
    t === 'SPY' ? { prices: market } : quote,
  )
  assert.deepEqual(result.funds, ['AAA'])
  assert.equal(result.stocks.length, 0)
})

test('entry follows filing, thresholds use filing day and every SPY date is required', () => {
  const prices = bars()
  const event = measure(flagged, market, prices)
  assert.deepEqual(event.returns, [0.05, 0.1, 0.2])
  assert.equal(event.liquid, true)
  assert.equal(measure(flagged, market, bars(4.99, 1000000)).liquid, false)
  assert.equal(measure(flagged, market, bars(5, 199999)).liquid, false)
  prices.prices.delete(calendar[15])
  assert.equal(measure(flagged, market, prices), undefined)
  assert.equal(measure({ ...flagged, filed: calendar[2] }, market, bars()), undefined)
})

test('exclude original issuers even if their accession changed, OTC and late filings', () => {
  const set = universe([flagged, clean], [{ cik: 1, accession: 'old' }], directory, calendar)
  assert.equal(set.excluded, 1)
  assert.deepEqual(set.candidates, [])
  assert.deepEqual(set.controls, [clean])
  assert.equal(universe([{ ...flagged, filed: calendar[2] }], [], directory, calendar).candidates.length, 0)
  assert.equal(universe([flagged], [], { data: [[1, 'A', 'AAA', 'OTC']] }, calendar).candidates.length, 0)
})

test('match by date, form and asset size before seeing prices', () => {
  const alternatives = [
    { ...clean, assets: 100, form: '10-K' },
    { ...clean, filed: calendar[1], assets: 100 },
    { ...clean, assets: 49 },
    { ...clean, assets: 201 },
  ]
  assert.equal(match(flagged, alternatives), undefined)
  assert.equal(match(flagged, [...alternatives, clean, { ...clean, assets: 71 }]), clean)
  const load = (t) => (t === 'SPY' ? { prices: market } : bars(t === 'BBB' ? 1 : 10))
  const result = study({ companies: [flagged, clean] }, [], directory, load)
  assert.deepEqual(result.windows[calendar[0]].exits, [calendar[6], calendar[11], calendar[21]])
  assert.equal(result.stocks[0].peer, undefined)
  assert.equal(result.stocks.length, 1)
})

test('equal weights, round-trip costs, median, hedge and matched subset', () => {
  const near = (a, b) => assert(Math.abs(a - b) < 1e-10)
  const result = compare(
    [
      { stock: 0.1, spy: 0, peer: 0.03 },
      { stock: -0.04, spy: 0.02 },
    ],
    0.002,
  )
  near(result.buy.average, 0.028)
  near(result.buy.median, 0.028)
  near(result.buy.worst, -0.042)
  near(result.short.average, -0.032)
  near(result.hedged.average, 0.008)
  near(result.shortHedged.average, -0.012)
  near(result.shortSpy.average, -0.012)
  near(result.spy.average, 0.01)
  near(result.withoutBest, -0.042)
  near(result.shortWithoutBest, -0.102)
  near(result.pairs.stocks, 0.098)
  near(result.pairs.peers, 0.028)
  assert.equal(result.beat, 1)
  assert.equal(compare([], 0), null)
})

test('all published trades link to unique flagged issuers and date-matched controls', () => {
  const read = (file) => JSON.parse(readFileSync(file))
  const data = read('trades.json')
  const scan = read('scan.json')
  const examples = read('filings.json')
  const known = new Set(examples.map((r) => r.cik))
  const rows = new Map(scan.companies.map((r) => [r.accession, r]))
  assert.equal(data.asOf, scan.asOf)
  for (const d of data.holds) {
    const events = eventsFor(data, scan.companies, [], d, 'all', 'all')
    assert.equal(events.length, data.stocks.length)
    assert.equal(new Set(events.map((r) => r.row.cik)).size, events.length)
    for (const e of events) {
      assert(!known.has(e.row.cik))
      assert(e.entry > e.row.filed && e.exit > e.entry && e.exit <= data.through)
      assert(Number.isFinite(e.stock) && Number.isFinite(e.spy))
      if (e.peerTicker) {
        const control = rows.get(data.peers[e.peerTicker].accession)
        assert(!control.flags && !known.has(control.cik))
        assert.equal(control.tickers[0], e.peerTicker)
        assert.equal(match(e.row, [control]), control)
        assert(Number.isFinite(e.peer))
      }
    }
  }
})
