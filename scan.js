// One row per SEC issuer. Keep automated matches separate from reviewed filing lines.
import { Fragment, h } from 'preact'
import { useMemo, useState } from 'preact/hooks'
import { ArrowUpRight, ChevronDown } from './icons.js'
import { day, num, shortValue, sourceLink } from './format.js'

const batch = 12
const tag = (r, key) => r.flags?.includes(key)
const filingIndex = (cik, accession) =>
  'https://www.sec.gov/Archives/edgar/data/' +
  cik +
  '/' +
  accession.replaceAll('-', '') +
  '/' +
  accession +
  '-index.html'

function link(url, label, anchor) {
  const href = sourceLink(url, anchor)
  return href && h('a', { href, target: '_blank', rel: 'noreferrer' }, label, h(ArrowUpRight, { size: 13 }))
}

export function ResearchNote({ note, showTitle = true }) {
  return h(
    'aside',
    { class: 'finding' },
    showTitle && h('b', null, note.title),
    h('p', null, note.text),
    h(
      'div',
      { class: 'references' },
      note.links.map(([label, id]) => link(note.url, label, id)),
    ),
  )
}

function facts(pairs) {
  return h(
    'dl',
    { class: 'figures' },
    pairs
      .filter(([, value]) => Number.isFinite(value))
      .map(([label, value]) => h('div', null, h('dt', null, label), h('dd', null, num(value)))),
  )
}

function Details({ row: r, note, study, openChart }) {
  const { currency, accession, prior } = r
  const ownership = study?.ownership
  const url = note?.url || study?.url || (accession && filingIndex(r.cik, accession))
  return h(
    'div',
    { class: 'details' },
    h(
      'div',
      { class: 'auditSource' },
      h('span', null, accession ? r.form + ' · Filed ' + day(r.filed) : 'CIK ' + r.cik),
      url && link(url, 'SEC filing'),
    ),
    r.missing && h('p', null, r.missing, '. There was too little data to run a comparison.'),
    note && h(ResearchNote, { note, showTitle: false }),
    r.conflicts &&
      !note &&
      h('p', null, r.conflicts.join('. '), '. Check the source lines for a tag or unit error.'),
    ownership
      ? h(
          'p',
          null,
          study.summary && !study.summary.endsWith('?')
            ? study.summary + ' '
            : 'The entire gap matches a separately reported stake held by outside owners. ',
          link(study.url, 'See the line', ownership.anchor),
        )
      : !note &&
          r.gap != null &&
          h(
            'p',
            null,
            r.otherEquity != null
              ? 'Using the separate stockholders’ equity figure closes the gap. Check which equity tag belongs to the balance sheet.'
              : r.match
                ? 'A temporary equity tag matches the gap exactly. Check the filing to confirm what it represents.'
                : 'The gap uses three figures. Separate ownership claims or an incorrect tag can explain the difference.',
          ),
    tag(r, 'outflow') &&
      h(
        'p',
        null,
        'Operating cash use equaled ',
        ((100 * -r.flow) / r.assets).toLocaleString('en-US', { maximumFractionDigits: 2 }),
        '% of assets despite a profit.',
        tag(r, 'repeat') && ' This also happened in the comparable period a year earlier.',
      ),
    accession &&
      h(
        'div',
        { class: 'numbers' },
        h(
          'div',
          null,
          h('b', null, 'Balance sheet · ', currency),
          h('small', null, day(r.period), ' · SEC tags'),
          facts([
            [r.otherCash != null ? 'Cash and equivalents tag' : 'Cash', r.cash],
            ['Separate cash tag', r.otherCash],
            ['Current assets', r.current],
            ['Total assets', r.assets],
            ['Current liabilities', r.currentLiabilities],
            ['Liabilities', r.liabilities],
            [r.otherEquity != null ? 'Consolidated equity tag' : 'Equity', r.equity],
            ['Stockholders’ equity tag', r.otherEquity],
            ['Reported liabilities + equity', r.total],
            ['Balance gap', r.gap],
            ['Outside stake', ownership?.amount],
            ['Gap after stake', ownership && r.gap - ownership.amount],
          ]),
          r.gap != null &&
            h(
              'small',
              null,
              'Assets − liabilities − equity. Estimated rounding allowance ',
              num(r.tolerance),
              '.',
            ),
        ),
        r.start &&
          h(
            'div',
            null,
            h('b', null, 'Profit and cash · ', currency),
            h('small', null, day(r.start), ' – ', day(r.period)),
            facts([
              ['Net income', r.earnings],
              ['Operating cash flow', r.flow],
            ]),
            prior &&
              h(
                Fragment,
                null,
                link(filingIndex(r.cik, prior.accession), 'Prior filing'),
                h('small', null, day(prior.start), ' – ', day(prior.period)),
                facts([
                  ['Net income', prior.earnings],
                  ['Operating cash flow', prior.flow],
                  ['Assets', prior.assets],
                ]),
              ),
          ),
      ),
    h(
      'div',
      { class: 'auditSource' },
      link(
        'https://data.sec.gov/api/xbrl/companyfacts/CIK' + String(r.cik).padStart(10, '0') + '.json',
        'SEC data · ' + r.cik,
      ),
      study && h('button', { onClick: () => openChart(study.ticker) }, 'See 20-day return →'),
    ),
  )
}

function headline(r, note, study) {
  if (note) return note.title
  if (r.missing) return r.missing
  if (r.conflicts) return r.conflicts[0]
  const amount = (n) => shortValue(Math.abs(n), r.currency)
  if (tag(r, 'outflow')) return amount(r.earnings) + ' profit · ' + amount(r.flow) + ' cash used'
  if (r.gap != null) return amount(r.gap) + (study?.ownership ? ' outside stake' : ' balance gap')
  return 'No flag in available figures'
}

function Status({ row, note, study }) {
  if (row.missing) return h('small', null, 'Skipped')
  if (note || study?.ownership) return h('small', { class: 'reviewed' }, 'Reviewed')
  if (row.conflicts) return h('small', { class: 'pending' }, 'Check totals')
  if (tag(row, 'repeat')) return h('small', { class: 'pending' }, 'Repeated')
  if (row.otherEquity != null) return h('small', null, 'Equity match')
  if (row.match) return h('small', null, 'Amount match')
  if (row.flags) return h('small', { class: 'pending' }, 'To check')
  return h('small', null, day(row.period))
}

function Methods({ rows, other }) {
  const count = (test) => num(rows.filter(test).length)
  return h(
    'details',
    { class: 'methods' },
    h('summary', null, 'What we checked'),
    h(
      'div',
      { class: 'studyHelp' },
      other
        ? h(
            'p',
            null,
            'This view covers additional SEC filers with comparable data but no entry in either ticker list. Some are subsidiaries or funds. A filing alone does not establish that the issuer has a publicly traded stock.',
          )
        : h(
            'p',
            null,
            'We combined the ',
            link('https://www.sec.gov/files/company_tickers_exchange.json', 'SEC ticker directory'),
            ' and ',
            link('https://www.sec.gov/files/company_tickers.json', 'company list'),
            ' and counted each issuer once. Coverage includes foreign issuers and OTC listings with SEC tickers. ',
            count((r) => r.missing),
            ' lacked usable recent figures.',
          ),
      h(
        'p',
        null,
        'We used the latest period with tagged assets in a 10-Q, 10-K, 20-F or 40-F, including amendments, filed within the past year. If none was available we checked 6-K filings. We compare figures in one currency from one filing and period. When a filing uses several currencies we take the most complete column, preferring USD on a tie.',
      ),
      h('b', null, 'Conflicting figures'),
      h(
        'p',
        null,
        'We looked for unequal balance sheet totals, negative assets, liabilities or cash, and parts larger than their totals. A tag can point to a number in a note instead of the balance sheet.',
      ),
      h('b', null, 'Balance gaps'),
      h(
        'p',
        null,
        count((r) => r.equity != null && r.liabilities != null),
        ' had assets, liabilities and equity. We subtract the last two from assets and allow for rounding based on shared trailing zeros. A matching temporary equity amount is a clue until the filing confirms it.',
      ),
      h('b', null, 'Profit alongside cash outflow'),
      h(
        'p',
        null,
        count((r) => r.start),
        ' had matching earnings and cash periods. We flag positive earnings with operating cash use above 1% of assets. ',
        count((r) => tag(r, 'repeat')),
        ' also met that test a year earlier. Seasonality can cause this.',
      ),
      h(
        'p',
        null,
        'Flags can overlap. These are research leads. They do not establish wrongdoing or predict a stock drop.',
      ),
      link(
        'https://www.sec.gov/search-filings/edgar-application-programming-interfaces',
        'SEC Company Facts',
      ),
    ),
  )
}

const categories = { totals: 'Conflicts', gap: 'Balance gaps', outflow: 'Profit vs. cash' }

export function Scanner({ scan, research, reviewed, openChart }) {
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(batch)
  const [expanded, expand] = useState(null)
  const [other, setOther] = useState(false)
  const rows = useMemo(() => scan.companies.filter((r) => other === !r.tickers.length), [scan, other])
  const { ordered, counts } = useMemo(() => {
    const priority = Object.keys(research)
    const rank = (r) => {
      const i = priority.indexOf(r.accession)
      if (i >= 0) return i
      if (r.conflicts) return priority.length
      if (reviewed.has(r.accession)) return priority.length + 1
      if (r.flags) return priority.length + 2
      return priority.length + (r.missing ? 4 : 3)
    }
    const ordered = [...rows].sort((a, b) => rank(a) - rank(b))
    const counts = {
      flagged: rows.filter((r) => r.flags).length,
      missing: rows.filter((r) => r.missing).length,
    }
    for (const key of Object.keys(categories)) counts[key] = rows.filter((r) => tag(r, key)).length
    return { ordered, counts }
  }, [rows, research, reviewed])
  const term = query.trim().toUpperCase()
  function include(r) {
    if (filter === 'all') return true
    if (filter === 'missing') return r.missing
    if (filter === 'flagged') return r.flags
    if (filter === 'reviewed') return research[r.accession] || reviewed.has(r.accession)
    if (filter === 'pending')
      return (
        r.flags && !research[r.accession] && !reviewed.has(r.accession) && !r.match && r.otherEquity == null
      )
    return tag(r, filter)
  }
  const visible = ordered.filter(
    (r) =>
      include(r) &&
      (!term ||
        r.company.toUpperCase().includes(term) ||
        r.tickers.some((t) => t.includes(term)) ||
        String(r.cik) === term.replace(/^0+/, '')),
  )
  if (term) visible.sort((a, b) => Number(b.tickers.includes(term)) - Number(a.tickers.includes(term)))
  function reset() {
    expand(null)
    setLimit(batch)
  }
  function choose(value) {
    reset()
    setFilter(value)
  }
  return h(
    'article',
    { class: 'studyCard scan' },
    h(
      'header',
      { class: 'studyTop' },
      h(
        'div',
        null,
        h('h3', null, num(counts.flagged), other ? ' other filers flagged' : ' issuers flagged'),
        other
          ? h(
              'p',
              null,
              num(rows.length),
              ' additional SEC filers had comparable figures. These issuers are outside both SEC ticker lists.',
            )
          : h(
              'p',
              null,
              num(rows.length - counts.missing),
              ' of ',
              num(rows.length),
              ' SEC issuers had comparable figures. A flag can have an ordinary explanation.',
            ),
      ),
    ),
    h(
      'div',
      { class: 'categories', role: 'group', 'aria-label': 'Filter by flag' },
      Object.entries(categories).map(([key, label]) =>
        h(
          'button',
          {
            'aria-pressed': filter === key,
            onClick: () => choose(filter === key ? 'all' : key),
          },
          h('strong', null, num(counts[key])),
          label,
        ),
      ),
    ),
    h(
      'div',
      { class: 'controls' },
      h('input', {
        type: 'search',
        value: query,
        placeholder: other ? 'Name or CIK' : 'Ticker, company or CIK',
        'aria-label': 'Search companies',
        onInput: (event) => {
          setQuery(event.currentTarget.value)
          reset()
        },
      }),
      h(
        'select',
        {
          'aria-label': 'Show companies',
          value: filter,
          onChange: (event) => choose(event.currentTarget.value),
        },
        Object.entries({
          all: 'All companies',
          flagged: 'All flags',
          ...categories,
          repeat: 'Repeat outflows',
          reviewed: 'Reviewed',
          pending: 'To check',
          missing: 'Missing data',
        }).map(([value, label]) => h('option', { value }, label)),
      ),
    ),
    h(
      'div',
      { class: 'scanMeta' },
      h('span', { role: 'status' }, num(visible.length), visible.length === 1 ? ' result' : ' results'),
      h(
        'button',
        {
          class: 'scope',
          onClick: () => {
            setOther(!other)
            setQuery('')
            choose('all')
          },
        },
        other ? 'Back to stocks' : 'Other SEC filers',
      ),
      h(Methods, { rows, other }),
    ),
    visible.slice(0, limit).map((row) => {
      const { cik, accession, tickers, company } = row
      const note = research[accession]?.cik === cik && research[accession]
      const study = reviewed.get(accession)?.cik === cik && reviewed.get(accession)
      const open = expanded === cik
      return h(
        'div',
        { key: cik, class: 'issuer' },
        h(
          'button',
          { class: 'row', 'aria-expanded': open, onClick: () => expand(open ? null : cik) },
          h('span', { class: 'ticker' }, term && tickers.includes(term) ? term : tickers[0] || cik),
          h('span', { class: 'about' }, h('span', null, company), h('b', null, headline(row, note, study))),
          h(Status, { row, note, study }),
          h(ChevronDown, { size: 16 }),
        ),
        open && h(Details, { row, note, study, openChart }),
      )
    }),
    !visible.length &&
      h(
        'p',
        { class: 'empty' },
        'No companies match. ',
        h(
          'button',
          {
            onClick: () => {
              setQuery('')
              choose('all')
            },
          },
          'Reset search',
        ),
      ),
    limit < visible.length &&
      h(
        'button',
        { class: 'more', onClick: () => setLimit(limit + batch) },
        'Show more ',
        h(ChevronDown, { size: 15 }),
      ),
  )
}
