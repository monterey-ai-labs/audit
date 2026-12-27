// Shares of initial trade value. Calendar windows can overlap, so a mean is
// per filing, never a compounded return or the growth of a single account.
export const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length

export function eventsFor(study, companies, examples, horizon, sample, flag) {
  const index = study.holds.indexOf(horizon)
  if (index < 0) throw Error('Unknown holding period')
  const filings = new Map(companies.filter((r) => r.accession).map((r) => [r.accession, r]))
  const rows = sample === 'examples' ? examples : study.stocks
  const events = []
  for (const r of rows) {
    const row = filings.get(r.accession)
    if (!row?.flags || !row.tickers.includes(r.ticker) || (sample === 'liquid' && !r.liquid)) continue
    if (flag !== 'all' && !row.flags.includes(flag)) continue
    if (sample === 'examples') {
      events.push({
        row,
        ticker: r.ticker,
        entry: r.dates[0],
        exit: r.dates[horizon],
        stock: r.stock[horizon],
        spy: r.market[horizon],
      })
    } else {
      const dates = study.windows[row.filed]
      const peer = study.peers[r.peer]
      events.push({
        row,
        ticker: r.ticker,
        entry: dates.entry,
        exit: dates.exits[index],
        stock: r.returns[index],
        spy: dates.spy[index],
        peer: peer?.returns[index],
        peerTicker: r.peer,
      })
    }
  }
  return events
}

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const half = Math.floor(values.length / 2)
  return {
    average: mean(values),
    median: (sorted[half] + sorted[values.length - 1 - half]) / 2,
    wins: values.filter((r) => r > 0).length / values.length,
    worst: sorted[0],
  }
}

export function compare(events, cost) {
  if (!events.length) return null
  const buy = (r) => r.stock - cost
  const ranked = [...events].sort((a, b) => b.stock - a.stock)
  const pairs = events.filter((r) => Number.isFinite(r.peer))
  return {
    buy: stats(events.map(buy)),
    short: stats(events.map((r) => -r.stock - cost)),
    // Equal dollar legs. Each pays the same percentage on half the notional.
    hedged: stats(events.map((r) => (r.stock - r.spy) / 2 - cost)),
    shortHedged: stats(events.map((r) => (r.spy - r.stock) / 2 - cost)),
    shortSpy: stats(events.map((r) => -r.spy - cost)),
    spy: stats(events.map((r) => r.spy)),
    beat: events.filter((r) => buy(r) > r.spy).length,
    best: ranked[0],
    biggestDrop: ranked.at(-1),
    shortWithoutBest: ranked.length > 1 ? mean(ranked.slice(0, -1).map((r) => -r.stock - cost)) : null,
    withoutBest: ranked.length > 1 ? mean(ranked.slice(1).map(buy)) : null,
    pairs: pairs.length && {
      n: pairs.length,
      stocks: mean(pairs.map(buy)),
      peers: mean(pairs.map((r) => r.peer - cost)),
    },
  }
}
