import { h, Fragment } from 'preact'
import { useState } from 'preact/hooks'
import { day, num } from './format.js'
import { compare, eventsFor, mean } from './trade-math.js'

const percent = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + (Math.abs(x) * 100).toFixed(2) + '%'
const money = (x) => (x < 0 ? '−' : x > 0 ? '+' : '') + '$' + (Math.abs(x) * 1000).toFixed(2)
const link = (href, text) => h('a', { href, target: '_blank', rel: 'noreferrer' }, text)
const prices = (t) => 'https://stockanalysis.com/stocks/' + t.toLowerCase() + '/history/'

function choice(label, value, change, options) {
  return h(
    'label',
    null,
    label,
    h(
      'select',
      { value, onChange: (e) => change(e.target.value) },
      Object.entries(options).map(([key, name]) => h('option', { value: key }, name)),
    ),
  )
}

function Results({ events, cost, days }) {
  const result = compare(events, cost)
  if (!result)
    return h('p', { class: 'studyHelp' }, 'No trades match. Try all price histories or another flag.')
  const { buy, short, hedged, spy, beat, pairs, best, withoutBest } = result
  const strategies = [
    ['Buy', buy],
    ['Short', short],
    ['Buy + hedge', hedged],
    ['Short + hedge', result.shortHedged],
    ['Short SPY', result.shortSpy],
    ['Buy SPY', spy],
  ]
  const months = [...new Set(events.map((r) => r.row.filed.slice(0, 7)))].sort()
  return h(
    Fragment,
    null,
    h(
      'div',
      { class: 'tradeLead', 'aria-live': 'polite' },
      h(
        'span',
        null,
        num(events.length),
        events.length === 1 ? ' stock · ' : ' stocks · ',
        days,
        ' trading days',
      ),
      h('h3', null, 'Buying ', percent(buy.average), ' · Shorting ', percent(short.average)),
      h(
        'p',
        null,
        num(beat),
        ' buys beat SPY. ',
        num(Math.round(short.wins * events.length)),
        ' of ',
        num(events.length),
        ' shorts made money. Per $1,000, shorting averaged ',
        money(short.average),
        ' versus ',
        money(result.shortSpy.average),
        ' for shorting SPY.',
      ),
    ),
    h(
      'table',
      { class: 'tradesTable', 'aria-label': 'Results per trade' },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          ['Trade', 'Average', 'Median', 'Worst', 'Profitable'].map((name) =>
            h('th', { scope: 'col' }, name),
          ),
        ),
      ),
      h(
        'tbody',
        null,
        strategies.map(([name, s]) =>
          h(
            'tr',
            null,
            h('th', { scope: 'row' }, name),
            h('td', { class: s.average >= 0 ? 'positive' : 'negative' }, percent(s.average)),
            h('td', null, percent(s.median)),
            h('td', null, percent(s.worst)),
            h('td', null, Math.round(100 * s.wins) + '%'),
          ),
        ),
      ),
    ),
    h(
      'p',
      { class: 'tradeNote' },
      'Each hedge pairs $500 of stock with a $500 trade in the opposite direction on SPY. Shorts assume shares were available and exclude borrowing fees and margin calls.',
    ),
    h(
      'section',
      { class: 'tradeChecks' },
      h('h4', null, 'Does the result hold up?'),
      withoutBest !== null &&
        h(
          'p',
          null,
          'Excluding the best buy, ',
          link(prices(best.ticker), best.ticker),
          ', buying averaged ',
          h('b', null, percent(withoutBest)),
          '.',
        ),
      result.shortWithoutBest !== null &&
        h(
          'p',
          null,
          'Excluding the best short, ',
          link(prices(result.biggestDrop.ticker), result.biggestDrop.ticker),
          ', shorting averaged ',
          h('b', null, percent(result.shortWithoutBest)),
          '.',
        ),
      !!pairs &&
        h(
          'p',
          null,
          'In ',
          num(pairs.n),
          ' same-day pairs, buying flagged stocks averaged ',
          h('b', null, percent(pairs.stocks)),
          ' versus ',
          h('b', null, percent(pairs.peers)),
          ' for unflagged companies with similar assets.',
        ),
      months.length > 1 &&
        h(
          'div',
          { class: 'months' },
          months.map((m) => {
            const rows = events.filter((r) => r.row.filed.startsWith(m))
            return h(
              'div',
              null,
              h(
                'span',
                null,
                new Date(m + '-01T12:00:00').toLocaleString('en-US', { month: 'short' }),
                ' buys · ',
                rows.length,
              ),
              h(
                'b',
                null,
                percent(mean(rows.map((r) => r.stock)) - cost),
                ' vs. ',
                percent(mean(rows.map((r) => r.spy))),
                ' SPY',
              ),
            )
          }),
        ),
      h(
        'p',
        { class: 'tradeCaution' },
        events.length < 2
          ? 'One result cannot establish a pattern.'
          : 'These trades overlap in one filing season. A winning result here needs another test on future filings.',
      ),
    ),
    h(
      'details',
      { class: 'auditRaw', key: days + '-' + cost + '-' + events.length },
      h('summary', null, 'See individual trades'),
      h(
        'div',
        { class: 'tradeList', tabIndex: 0 },
        [...events]
          .sort((a, b) => a.ticker.localeCompare(b.ticker))
          .map((e) =>
            h(
              'div',
              null,
              h(
                'div',
                null,
                link(prices(e.ticker), e.ticker),
                ' · Buy ',
                money(e.stock - cost),
                ' · Short ',
                money(-e.stock - cost),
                ' · SPY ',
                money(e.spy),
                e.peerTicker &&
                  h(
                    'span',
                    null,
                    ' · Buy ',
                    link(prices(e.peerTicker), e.peerTicker),
                    ' ',
                    money(e.peer - cost),
                  ),
              ),
              h('small', null, day(e.entry), ' – ', day(e.exit), ' · Per $1,000'),
            ),
          ),
      ),
    ),
  )
}

function Method({ study }) {
  return h(
    'details',
    { class: 'auditRaw' },
    h('summary', null, 'Data and assumptions'),
    h(
      'div',
      { class: 'studyHelp' },
      h(
        'p',
        null,
        'We used the ',
        link('https://www.sec.gov/files/company_tickers_exchange.json', 'SEC directory'),
        ' and kept USD 10-Q and 10-K filings from the scan. The first symbol had to be on the NYSE or Nasdaq, with one through four letters or five ending in A or B.',
      ),
      h(
        'p',
        null,
        day(study.start),
        ' to ',
        day(study.end),
        ' was the available filing window. We set aside the ',
        study.excluded,
        ' selected examples and ',
        study.funds.length,
        ' exchange-traded funds. Of the remaining ',
        num(study.stocks.length + study.missing.length),
        ', ',
        num(study.stocks.length),
        ' had complete prices.',
        study.missing.length
          ? ' Missing histories include ' + study.missing.slice(0, 6).join(', ') + '.'
          : '',
        ' The default also requires a filing-day close of at least $5 and closing price times volume of at least $1 million.',
      ),
      h(
        'p',
        null,
        'We use ',
        link('https://stockanalysis.com/etf/spy/history/', 'Stock Analysis adjusted closes'),
        ' through ',
        day(study.through),
        '. Entry is the next trading close after filing. Exit is 5, 10 or 20 trading days later. Each stock must have prices for all 21 matching SPY dates.',
      ),
      h(
        'p',
        null,
        'Every filing gets equal weight. We deduct the selected cost once per trade, including both halves of the hedge. Shorting reverses the return before costs. Buying SPY tracks the S&P 500 over the same dates with no trading costs. Shorting SPY includes the selected cost. Taxes and interest are excluded.',
      ),
      h(
        'p',
        null,
        'For the default screen, we also look for the closest unflagged filer by assets on the same date and form, between half and twice the size. We keep pairs when both pass the trading screen. A comparison stock can appear more than once. Industries can differ.',
      ),
      h(
        'p',
        null,
        'We used the issuer list at the scan date and one filing per company. Delisted stocks and earlier filings may be missing. Requiring a full price history can skew returns. Trying many filters increases the chance of a lucky result.',
      ),
    ),
  )
}

export function TradeTest({ study, companies, examples }) {
  const [sample, setSample] = useState('liquid')
  const [flag, setFlag] = useState(() => {
    const choice = new URLSearchParams(location.search).get('flag')
    return ['outflow', 'gap', 'totals', 'repeat'].includes(choice) ? choice : 'all'
  })
  const [days, setDays] = useState(20)
  const [cost, setCost] = useState('0.002')
  const events = eventsFor(study, companies, examples, days, sample, flag)
  const liquid = study.stocks.filter((s) => s.liquid).length
  return h(
    'section',
    { class: 'studyCard tradeTest', 'aria-label': 'Historical trade test' },
    h(
      'div',
      { class: 'tradeOptions' },
      choice('Stocks', sample, setSample, {
        liquid: '$5+ and $1M+ traded (' + liquid + ')',
        all: 'All price histories (' + study.stocks.length + ')',
        examples: 'Selected ' + examples.length + ' only',
      }),
      choice('Filing flag', flag, setFlag, {
        all: 'All flags',
        gap: 'Balance gaps',
        outflow: 'Profit vs. cash',
        repeat: 'Repeat outflows',
        totals: 'Conflicting totals',
      }),
      choice('Trading days', days, (v) => setDays(Number(v)), {
        5: '5 days',
        10: '10 days',
        20: '20 days',
      }),
      choice('Round-trip cost', cost, setCost, { 0: '0%', 0.002: '0.20%', 0.01: '1.00%' }),
    ),
    h(
      'p',
      { class: 'tradeNote' },
      'Enter at the next close after filing. ',
      sample === 'examples'
        ? 'These examples were chosen after the results were known.'
        : 'The selected ' + study.excluded + ' examples are excluded.',
    ),
    flag === 'repeat' &&
      h(
        'p',
        { class: 'tradeNote' },
        'These companies reported a profit but used more than 1% of assets in operating cash in both the current period and the comparable period a year earlier.',
      ),
    h(Results, { events, cost: Number(cost), days }),
    h(Method, { study }),
  )
}
