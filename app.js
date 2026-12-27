// filings.json is what the filings reported, prices.json is how each stock and an S&P 500 fund did over the next 20 trading days,
// and lines.json is where a filing explains a gap in its balance sheet. h() makes an element: h(tag, attributes, ...children).
import { Fragment, h, render } from 'preact'
import { useEffect, useId, useState } from 'preact/hooks'
import { ArrowUpRight, Check, ChevronDown, X } from './icons.js'
import { day, num, shortValue, sourceLink } from './format.js'
import { Scanner, ResearchNote } from './scan.js'
import { TradeTest } from './trades.js'

const [filings, prices, lines, scan, research, trades] = await Promise.all(
  ['filings', 'prices', 'lines', 'scan', 'research', 'trades'].map((f) =>
    fetch('./' + f + '.json').then((r) => r.json()),
  ),
)

function ownershipMatch(row) {
  const prior = lines[row.accession]
  const line = row.ownership || (prior?.ticker === row.ticker && prior?.sha === row.sha && prior)
  if (!row.followup || !line?.anchor || line.amount !== row.difference || !(line.amount > row.tolerance))
    return
  const { assets, liabilities, equity } = row.values || {}
  if (assets - liabilities - equity === line.amount) return line
}

const priceSource = (ticker) =>
  'https://stockanalysis.com/' +
  (ticker === 'SPY' ? 'etf/' : 'stocks/') +
  ticker.toLowerCase() +
  '/history/'

function matchesFor(rows) {
  const seen = new Set()
  const matches = []
  for (const row of rows) {
    const p = prices[row.accession]
    if (!row.followup || !p || p.ticker !== row.ticker || p.filed !== row.filed || seen.has(row.ticker))
      continue
    seen.add(row.ticker)
    matches.push({ row, accession: row.accession, ...p })
  }
  return matches
}

function comparison(matches) {
  if (!matches.length) return null
  const mean = (key) =>
    matches[0][key].map((_, d) => matches.reduce((sum, m) => sum + m[key][d], 0) / matches.length)
  return {
    stock: mean('stock'),
    market: mean('market'),
    lagged: matches.filter((m) => m.stock.at(-1) < m.market.at(-1)).length,
  }
}

function flagTypes(row) {
  const { earnings, cash: flow, assets } = row.values || {}
  const types = []
  if (earnings > 0 && flow < 0 && -flow > Math.abs(assets) * 0.01) types.push('Cash outflow')
  if (Math.abs(row.difference) > row.tolerance) types.push('Balance gap')
  return types
}

const dollars = (value) => Math.round(1000 * (1 + value))

const cash = (value) => '$' + num(dollars(value))

const pct = (value) => (value < 0 ? '−' : value > 0 ? '+' : '') + Math.abs(100 * value).toFixed(1) + '%'

const start = (date) =>
  new Date(date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
const names = {
  JPM: 'JPMorgan',
  MS: 'Morgan Stanley',
  UNH: 'UnitedHealth',
  SPGI: 'S&P Global',
  BNY: 'BNY',
  ICE: 'ICE',
  MMM: '3M',
  BLK: 'BlackRock',
  BX: 'Blackstone',
  UBER: 'Uber',
  VFC: 'VF',
  STT: 'State Street',
  MOD: 'Modexus',
}

const nameOf = ({ ticker, row }) =>
  names[ticker] ||
  row.company
    .replace(/\/.*$/, '')
    .replace(/[,.]/g, '')
    .replace(/\s+(&\s+CO|INC|CORP|CORPORATION|CO|PLC|LTD|GROUP|HOLDINGS|COMPANY)\b/gi, '')
    .trim()
    .replace(/[A-Z]{5,}/g, (w) => w[0] + w.slice(1).toLowerCase())

const money = (n) =>
  '$' + Math.abs(n).toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 })

function coordinates(result) {
  const values = [...result.stock, ...result.market]
  const low = Math.min(...values)
  const high = Math.max(...values)
  const y = (v) => 93 - (86 * (v - low)) / Math.max(high - low, 1e-3)
  const line = (series) => series.map((v, d) => (d ? 'L' : 'M') + d * 5 + ' ' + y(v)).join('')
  return { y, line }
}

function Spark({ series }) {
  const { line, y } = coordinates({ stock: series, market: [] })
  return h(
    'svg',
    { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
    h('path', { class: 'sparkStart', d: 'M0 ' + y(0) + 'H100' }),
    h('path', { d: line(series) }),
  )
}

function ReturnPlot({ result, name, inspect, cursor }) {
  const id = useId()
  const { line, y } = coordinates(result)
  const index = cursor ?? 20
  function point(e) {
    const rect = e.currentTarget.getBoundingClientRect()
    inspect(Math.max(0, Math.min(20, Math.round(((e.clientX - rect.left) * 20) / rect.width))))
  }
  function key(e) {
    const keys = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: 20, Escape: null }
    if (!Object.hasOwn(keys, e.key)) return
    e.preventDefault()
    e.stopPropagation()
    inspect(e.key === 'Escape' ? null : Math.max(0, Math.min(20, keys[e.key])))
  }
  return h(
    'div',
    {
      class: 'returnChart',
      tabIndex: '0',
      role: 'slider',
      'aria-label': 'Compare $1,000 over 20 trading days',
      'aria-valuemin': '0',
      'aria-valuemax': '20',
      'aria-valuenow': index,
      'aria-valuetext':
        'Day ' +
        index +
        ', ' +
        name +
        ' ' +
        cash(result.stock[index]) +
        ', S&P 500 fund ' +
        cash(result.market[index]),
      onKeyDown: key,
      onPointerMove: point,
      onPointerDown: point,
      onPointerLeave: (e) => {
        if (e.pointerType !== 'touch') inspect(null)
      },
      onClick: (e) => e.stopPropagation(),
      onBlur: () => inspect(null),
      onPointerCancel: () => inspect(null),
    },
    h(
      'div',
      { class: 'returnPlot' },
      h(
        'svg',
        { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
        h(
          'defs',
          null,
          h(
            'linearGradient',
            { id, x1: '0', x2: '0', y1: '0', y2: '1' },
            h('stop', { 'stop-color': 'var(--stock)', 'stop-opacity': '.16' }),
            h('stop', { offset: '1', 'stop-color': 'var(--stock)', 'stop-opacity': '0' }),
          ),
        ),
        h('path', { class: 'returnStart', d: 'M0 ' + y(0) + 'H100' }),
        h(
          'g',
          { class: 'returnLines' },
          h('path', { d: line(result.stock) + 'V100H0Z', fill: 'url(#' + id + ')' }),
          ['market', 'stock'].map((k) =>
            h('path', { key: k, class: 'returnLine', d: line(result[k]), stroke: 'var(--' + k + ')' }),
          ),
        ),
      ),
      h('span', { class: 'returnBase', style: { top: y(0) + '%' } }, '$1,000'),
      cursor != null &&
        h(
          'i',
          { class: 'returnCursor', style: { left: index * 5 + '%' } },
          h(
            'span',
            { style: { transform: 'translateX(-' + index * 5 + '%)' } },
            index ? 'Day ' + index : 'Start',
          ),
        ),
      ['market', 'stock'].map((k) =>
        h('i', {
          key: k,
          class: 'returnDot',
          style: { left: index * 5 + '%', top: y(result[k][index]) + '%', color: 'var(--' + k + ')' },
        }),
      ),
    ),
  )
}

function Sources({ matches }) {
  return h(
    'div',
    { class: 'studyHelp' },
    h('b', null, 'How the comparison works'),
    h(
      'p',
      null,
      'Split a hypothetical $1,000 equally across the stocks. Start each at the first trading close after its filing. Compare each share of the money with the same amount in',
      ' ',
      h(
        'a',
        { href: priceSource('SPY'), target: '_blank', rel: 'noreferrer' },
        'SPY ',
        h(ArrowUpRight, { size: 12 }),
      ),
      ', an S&P 500 fund, on the same dates.',
    ),
    h(
      'p',
      null,
      'We use adjusted closing prices from Stock Analysis for 20 trading days. The filings have different start dates. We average their returns before fees or taxes. Choose a stock for its dates and sources.',
    ),
    h(
      'p',
      null,
      'We reviewed ',
      num(matches.length),
      ' ',
      matches.length === 1 ? 'filing' : 'filings',
      ' in this selection. The original eight and twelve additional examples are historical and include explained gaps. This small sample cannot show whether flags predict returns across the full scan.',
    ),
  )
}

function reason({ row }) {
  const { earnings, cash: flow } = row.values || {}
  if (flagTypes(row).includes('Cash outflow'))
    return (
      'Flagged for reporting ' + money(earnings) + ' in profit while using ' + money(flow) + ' in cash.'
    )
  return (
    'Flagged for a ' +
    money(row.difference) +
    ' gap in its balance sheet' +
    (ownershipMatch(row) ? ', later explained by an outside stake.' : '.')
  )
}

function MarketStudy({ matches, initialTicker }) {
  const [ticker, choose] = useState(initialTicker)
  const [cursor, inspect] = useState(null)
  const [proof, show] = useState(false)
  const picked = matches.find((m) => m.ticker === ticker)
  const result = picked || comparison(matches)
  const d = cursor ?? 20
  const name = picked ? nameOf(picked) : 'Selected stocks'
  const spread = dollars(result.stock[20]) - dollars(result.market[20])
  const explained = matches.filter((m) => ownershipMatch(m.row)).length
  const sorted = [...matches].sort((a, b) => b.stock[20] - a.stock[20])
  function pick(next) {
    choose(next)
    inspect(null)
    show(false)
  }
  return h(
    'div',
    { class: 'studyCard' },
    h(
      'div',
      { class: 'studyTop' },
      h(
        'div',
        null,
        h(
          'h3',
          null,
          name,
          ' ',
          spread === 0
            ? 'matched the market'
            : h(Fragment, null, spread > 0 ? 'beat' : 'trailed', ' the market by $', num(Math.abs(spread))),
        ),
        h(
          'p',
          null,
          picked
            ? reason(picked)
            : 'What $1,000 became, split across ' +
                num(matches.length) +
                ' historical examples. ' +
                num(result.lagged) +
                ' trailed the S&P 500 fund over 20 trading days.',
        ),
      ),
      picked &&
        h(
          'button',
          { class: 'studyAll', onClick: () => pick(null) },
          h(X, { size: 14 }),
          ' All ',
          num(matches.length),
        ),
    ),
    h(
      'div',
      { class: 'returnValues' },
      ['stock', 'market'].map((k) =>
        h(
          'div',
          { key: k, class: 'series-' + k },
          h('span', null, h('i', null), k === 'stock' ? name : 'S&P 500 fund'),
          h('strong', null, cash(result[k][d])),
          ' ',
          h('small', null, pct(result[k][d])),
        ),
      ),
    ),
    h(ReturnPlot, { key: ticker, result, name, cursor, inspect }),
    h(
      'div',
      { class: 'stockTiles', role: 'group', 'aria-label': 'Compare one stock with the market' },
      sorted.map((m) =>
        h(
          'button',
          {
            key: m.ticker,
            class: m.stock[20] < 0 ? 'fell' : 'rose',
            'aria-pressed': m === picked,
            onClick: () => pick(m === picked ? null : m.ticker),
          },
          h('span', null, nameOf(m)),
          h('b', null, pct(m.stock[20])),
          h(Spark, { series: m.stock }),
        ),
      ),
    ),
    h(
      'div',
      { class: 'studyNote' },
      h(
        'span',
        null,
        picked
          ? start(picked.dates[0]) + ' – ' + start(picked.dates[20]) + ' · 20 trading days'
          : (explained
              ? num(explained) + ' of ' + num(matches.length) + ' had gaps explained by outside stakes. '
              : '') + 'Past filings only.',
      ),
      picked &&
        h(
          'button',
          { 'aria-expanded': proof, onClick: () => show(!proof) },
          'See the filing ',
          h(ChevronDown, { size: 14 }),
        ),
    ),
    picked &&
      proof &&
      h(
        'div',
        { class: 'studyProof' },
        h(Evidence, { row: picked.row }),
        h(
          'p',
          { class: 'studySource' },
          [picked.ticker, 'SPY'].map((t) =>
            h(
              'a',
              { key: t, href: priceSource(t), target: '_blank', rel: 'noreferrer' },
              t,
              ' prices ',
              h(ArrowUpRight, { size: 13 }),
            ),
          ),
        ),
      ),
  )
}

function Evidence({ row: r }) {
  const sec = sourceLink(r.url, r.anchor)
  const registry = sourceLink(r.registry?.url, null, true)
  const types = flagTypes(r)
  const line = ownershipMatch(r)
  const detail = line && sourceLink(r.url, line.anchor)
  const amount = (v) =>
    Number.isFinite(v) ? v.toLocaleString('en-US', { maximumFractionDigits: 12 }) : 'Not reported'
  return h(
    'div',
    { class: 'auditProof' },
    h(
      'div',
      { class: 'auditSource' },
      h('span', null, r.form, ' · Filed ', day(r.filed)),
      sec &&
        h(
          'a',
          { href: sec, target: '_blank', rel: 'noreferrer' },
          'SEC filing ',
          h(ArrowUpRight, { size: 14 }),
        ),
    ),
    research[r.accession] && h(ResearchNote, { note: research[r.accession] }),
    !research[r.accession] &&
      r.followup &&
      types.includes('Cash outflow') &&
      h(
        'p',
        { class: 'auditReason' },
        'The company reported ',
        shortValue(r.values.earnings, r.currency),
        ' in profit while operations used',
        ' ',
        shortValue(-r.values.cash, r.currency),
        ' in cash. The timing of payments can cause this.',
      ),
    line
      ? h(
          'p',
          { class: 'auditReason explained' },
          'The ',
          shortValue(line.amount, r.currency),
          ' gap matches a stake held by outside owners. The company lists it separately as redeemable noncontrolling interests.',
          ' ',
          detail &&
            h(
              'a',
              { href: detail, target: '_blank', rel: 'noreferrer' },
              'See the line in the filing ',
              h(ArrowUpRight, { size: 13 }),
            ),
        )
      : r.followup &&
          types.includes('Balance gap') &&
          h(
            'p',
            { class: 'auditReason' },
            'The three balance sheet totals differ by ',
            shortValue(Math.abs(r.difference), r.currency),
            '. Items listed separately can explain a gap like this.',
          ),
    r.followup && !types.length && r.reason && h('p', { class: 'auditReason' }, r.reason),
    h(
      'details',
      { class: 'auditRaw' },
      h('summary', null, 'Filing numbers and notes'),
      r.summary && h('p', null, r.summary),
      h(
        'div',
        { class: 'auditEvidence' },
        h(
          'div',
          null,
          h('b', null, 'Balance sheet ', r.currency && '· ' + r.currency),
          r.period && h('small', null, 'As of ', day(r.period)),
          h(
            'dl',
            null,
            [
              ['Assets', r.values?.assets],
              ['Liabilities', r.values?.liabilities],
              ['Equity', r.values?.equity],
              ...(line
                ? [
                    ['Original gap', r.difference],
                    ['Outside stake', line.amount],
                    ['Remaining gap', r.difference - line.amount],
                  ]
                : [['Difference', r.difference]]),
            ].map(([key, v]) => h('div', null, h('dt', null, key), h('dd', null, amount(v)))),
          ),
          h(
            'small',
            null,
            line ? 'Original gap' : 'Difference',
            ' = assets minus liabilities and equity',
            Number.isFinite(r.tolerance) && r.tolerance > 0
              ? ' · Rounding tolerance ' + amount(r.tolerance)
              : '',
          ),
          Number.isFinite(r.values?.earnings) &&
            Number.isFinite(r.values?.cash) &&
            h(
              'div',
              { class: 'auditCash' },
              h('b', null, 'Results ', r.currency && '· ' + r.currency),
              r.cashStart && r.period && h('small', null, day(r.cashStart), ' – ', day(r.period)),
              h(
                'dl',
                null,
                h('div', null, h('dt', null, 'Earnings'), h('dd', null, amount(r.values.earnings))),
                h('div', null, h('dt', null, 'Operating cash flow'), h('dd', null, amount(r.values.cash))),
              ),
            ),
        ),
        r.quote &&
          h(
            'div',
            { class: 'auditNote' },
            h('b', null, r.section || 'Filing note'),
            h('blockquote', null, '“', r.quote, '”'),
            registry &&
              h(
                'a',
                { href: registry, target: '_blank', rel: 'noreferrer' },
                'Companies House · ',
                r.registry.name,
                h(ArrowUpRight, { size: 13 }),
              ),
          ),
      ),
    ),
    h(
      'div',
      { class: 'auditProofEnd' },
      h('span', null, h(Check, { size: 14 }), num(r.checks), ' checks'),
      h('span', null, 'CIK ', r.cik),
    ),
  )
}

const priced = matchesFor(filings)
const originals = new Set(['WELL', 'APH', 'LIN', 'MS', 'RTX', 'UNH', 'TSLA', 'JPM'])
const groups = {
  All: priced,
  Original: priced.filter((m) => originals.has(m.ticker)),
  Added: priced.filter((m) => !originals.has(m.ticker)),
}
const reviewed = new Map(filings.map((row) => [row.accession, { ...row, ownership: ownershipMatch(row) }]))
const views = { scan: 'Filing scan', returns: '20-day returns', 'trade-test': 'Trade test' }
const activeView = () => {
  const key = location.hash.slice(1)
  return Object.hasOwn(views, key) ? key : 'scan'
}

function Page() {
  const [help, show] = useState(false)
  const [view, change] = useState(activeView)
  useEffect(() => {
    const sync = () => change(activeView())
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  const [group, select] = useState('All')
  const [initialTicker, pick] = useState(null)
  const matches = groups[group]
  function navigate(key) {
    change(key)
    location.hash = key
  }
  function openChart(ticker) {
    select('All')
    pick(ticker)
    navigate('returns')
    window.scrollTo(0, 0)
  }
  return h(
    'section',
    { class: 'auditBox filingStudy', 'aria-label': 'Filing research and stock performance' },
    h(
      'div',
      { class: 'studyNav' },
      h(
        'div',
        { class: 'switch', role: 'group', 'aria-label': 'View' },
        Object.entries(views).map(([key, label]) =>
          h('button', { 'aria-pressed': view === key, onClick: () => navigate(key) }, label),
        ),
      ),
      h('time', { dateTime: scan.asOf }, day(scan.asOf)),
    ),
    h('div', { hidden: view !== 'scan' }, h(Scanner, { scan, research, reviewed, openChart })),
    view === 'trade-test' && h(TradeTest, { study: trades, companies: scan.companies, examples: priced }),
    view === 'returns' &&
      h(
        Fragment,
        null,
        h(
          'div',
          { class: 'groups', role: 'group', 'aria-label': 'Price sample' },
          Object.entries(groups).map(([label, groupRows]) =>
            h(
              'button',
              {
                'aria-pressed': label === group,
                onClick: () => {
                  select(label)
                  pick(null)
                },
              },
              label,
              ' ',
              groupRows.length,
            ),
          ),
        ),
        h(MarketStudy, { key: group + initialTicker, matches, initialTicker }),
        h(
          'div',
          { class: 'studyFoot' },
          h(
            'button',
            { 'aria-expanded': help, onClick: () => show(!help) },
            'How it works ',
            h(ChevronDown, { size: 14 }),
          ),
        ),
        help && h(Sources, { matches }),
      ),
  )
}
render(h(Page, null), document.querySelector('main'))
