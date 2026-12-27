import { parseDocument } from 'htmlparser2'
import { findAll, textContent } from 'domutils'
import { digest } from './sec.mjs'
export const MODEL = 'gpt-6.3-astra'
const normalization = (s) => s.replace(/[\s\u00a0]+/g, ' ').trim()
const tags = (root, tag) => findAll((e) => e.name === tag, root.children)
const clean = (n) => normalization(textContent(n))
const tagNames = {
  assets: ['Assets'],
  liabilities: ['Liabilities'],
  equity: [
    'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest',
    'Equity',
    'StockholdersEquity',
  ],
  earnings: ['NetIncomeLoss', 'ProfitLoss'],
  cash: ['NetCashProvidedByUsedInOperatingActivities', 'CashFlowsFromUsedInOperatingActivities'],
  ownership: [
    'RedeemableNoncontrollingInterestEquityCarryingAmount',
    'RedeemableNoncontrollingInterestEquityRedemptionValue',
    'RedeemableNoncontrollingInterestEquityOtherFairValue',
    'TemporaryEquityCarryingAmountIncludingPortionAttributableToNoncontrollingInterests',
  ],
}
const wanted = new Set(Object.values(tagNames).flat())
function notesOf(root, continuations) {
  const sections = []
  for (const e of tags(root, 'ix:nonnumeric')) {
    const { name, id } = e.attribs
    if (
      !name ||
      !/^(?:us-gaap|ifrs-full):.+(?:TextBlock|Explanatory)$/i.test(name) ||
      /TableTextBlock|ScheduleOf/.test(name)
    )
      continue
    let node = e,
      s = '',
      depth = 0
    while (node && depth++ < 28 && s.length < 80000) {
      // Keep the text in reading order, with separators between paragraphs.
      const pieces = []
      const visit = (n) => {
        if (n.type === 'text') pieces.push(n.data)
        else if (n.name !== 'ix:exclude') {
          const block = /^(p|div|td|br|tr|li)$/.test(n.name)
          if (block) pieces.push(' ')
          n.children?.forEach(visit)
          if (block) pieces.push(' ')
        }
      }
      visit(node)
      s += ' ' + pieces.join('')
      node = continuations.get(node.attribs.continuedat)
    }
    s = normalization(s)
    if (s.length < 95) continue
    const section = name
      .split(':')[1]
      .replace(/(?:Disclosure|Policy|Explanatory|TextBlock)+$/gi, '')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
    const focus =
      /restat(?:ement|ed)|previously reported|correction of|material weakness|related part(?:y|ies)|going concern|reclassif(?:ied|ication)|impairment (?:loss|charge)|change in (?:estimate|accounting)|allowance for credit losses|contract liabilities/i
    const hit = s.search(focus)
    const stop = hit < 0 ? -1 : s.lastIndexOf('. ', hit)
    const start = stop < 0 ? 0 : stop + 2
    const from = hit < 0 ? 0 : Math.max(start > hit ? 0 : start, hit - 170)
    const text = s.slice(from, from + 940).trim()
    const importance =
      (hit >= 0 ? 9 : 0) +
      (/restat(?:ement|ed)|correction of|material weakness|going concern/i.test(text) ? 10 : 0) +
      (/receivable|credit loss|inventory|revenue recognition|contingenc|impairment|debt|borrowings/i.test(
        section,
      )
        ? 4
        : 0)
    if (text.length > 85 && !sections.some((o) => o.text.slice(0, 80) === text.slice(0, 80)))
      sections.push({ anchor: /^[\w:.-]{1,160}$/.test(id || '') ? id : '', section, text, importance })
  }
  return sections.sort((a, b) => b.importance - a.importance).slice(0, 4)
}
// Read only consolidated, dimension-free, currency-denominated inline facts.
// Ambiguous duplicate tags are withheld, never resolved by a model.
export function extract(filing, html) {
  const root = parseDocument(html, { decodeEntities: true })
  const contexts = new Map(),
    units = new Map()
  for (const e of tags(root, 'xbrli:context')) {
    if (tags(e, 'xbrli:segment').length || tags(e, 'xbrli:scenario').length) continue
    const field = (key) => clean(tags(e, 'xbrli:' + key)[0] || [])
    if (+field('identifier') !== filing.cik) continue
    const end = field('instant') || field('enddate')
    if (end === filing.period) contexts.set(e.attribs.id, field('startdate') || null)
  }
  for (const e of tags(root, 'xbrli:unit')) {
    const unit = clean(e).match(/^iso4217:([A-Z]{3})$/i)
    if (unit) units.set(e.attribs.id, unit[1].toUpperCase())
  }
  const entries = []
  for (const e of tags(root, 'ix:nonfraction')) {
    const a = e.attribs,
      [taxonomy, tag] = a.name?.split(':') || []
    if (
      !['us-gaap', 'ifrs-full'].includes(taxonomy) ||
      !wanted.has(tag) ||
      !contexts.has(a.contextref) ||
      !units.has(a.unitref) ||
      a['xsi:nil'] === 'true'
    )
      continue
    const fmt = a.format?.split(':').pop()
    if (fmt && !['num-dot-decimal', 'numdotdecimal', 'num-unit-decimal', 'numdotdecimalin'].includes(fmt))
      continue
    const raw = clean(e).replace(/[,\s]/g, '')
    if (!/^-?\d+(?:\.\d+)?$/.test(raw)) continue
    const scale = Number(a.scale || 0),
      decimals = a.decimals === 'INF' ? 16 : Number(a.decimals)
    const val = Number(raw) * 10 ** scale * (a.sign === '-' ? -1 : 1)
    if (!Number.isSafeInteger(val) || !Number.isInteger(decimals) || decimals < -12) continue
    // Temporary equity can cover several kinds of claims. Require the actual
    // row to identify redeemable noncontrolling interests before linking it.
    let anchor
    if (tagNames.ownership.includes(tag)) {
      let row = e.parent
      while (row && row.name !== 'tr') row = row.parent
      if (!row || !/\bredeemable non[- ]?controlling interests?\b/i.test(row.children.map(clean).join(' ')))
        continue
      if (!/^[\w:.-]{1,160}$/.test(a.id || '')) continue
      anchor = a.id
    }
    entries.push({
      ...(anchor && { anchor }),
      taxonomy,
      tag,
      currency: units.get(a.unitref),
      start: contexts.get(a.contextref),
      val,
      decimals,
    })
  }
  function choose(key, currency, start = null, taxonomy) {
    for (const tag of tagNames[key]) {
      const matches = entries.filter(
        (r) =>
          r.tag === tag &&
          (!currency || r.currency === currency) &&
          r.start === start &&
          (!taxonomy || r.taxonomy === taxonomy),
      )
      if (!matches.length) continue
      if (matches.some((x) => x.val !== matches[0].val || x.currency !== matches[0].currency)) return
      return matches[0]
    }
  }
  const assets = choose('assets')
  if (!assets) return
  const { currency, taxonomy } = assets
  const liabilities = choose('liabilities', currency, null, taxonomy),
    equity = choose('equity', currency, null, taxonomy)
  if (!liabilities || !equity) return
  const items = { assets, liabilities, equity }
  for (const start of [...new Set(entries.map((x) => x.start).filter(Boolean))].sort()) {
    const earnings = choose('earnings', currency, start, taxonomy),
      cash = choose('cash', currency, start, taxonomy)
    if (earnings && cash) {
      Object.assign(items, { earnings, cash })
      break
    }
  }
  const notes = notesOf(root, new Map(tags(root, 'ix:continuation').map((n) => [n.attribs.id, n])))
  if (!notes.length) return
  const ownership = choose('ownership', currency, null, taxonomy)
  return { filing, currency, items, notes, sha: digest(html), ownership }
}
export function numbers(packet) {
  const { assets, liabilities, equity, earnings, cash } = packet.items
  const difference = assets.val - liabilities.val - equity.val
  const tolerance = [assets, liabilities, equity].reduce((n, r) => n + 0.5 * 10 ** -r.decimals, 0)
  const reasons = []
  if (Math.abs(difference) > tolerance)
    reasons.push('Balance gap exceeds rounding. Check temporary equity and minority interests.')
  if (
    earnings &&
    cash &&
    earnings.val > 0 &&
    cash.val < 0 &&
    Math.abs(cash.val) > 0.01 * Math.abs(assets.val)
  )
    reasons.push(
      'Positive earnings and operating cash outflow above 1% of assets. Check working capital and seasonality.',
    )
  return { difference, tolerance, reason: reasons.join(' ') }
}
export function promptFor(packet) {
  const {
    filing: { company, period, accession, form },
    currency,
    notes,
    items,
  } = packet
  return {
    company,
    period,
    accession,
    form,
    currency,
    values: Object.fromEntries(Object.entries(items).map(([k, v]) => [k, v.val])),
    cashPeriodStart: items.cash?.start,
    notes: notes.map(({ section, text }, i) => ({ i, section, text })),
  }
}
function confirmed({ filing, currency }, f, facts) {
  const matches = facts[f.taxonomy]?.[f.tag]?.units?.[currency]?.filter(
    (r) =>
      r.accn === filing.accession &&
      r.form === filing.form &&
      r.end === filing.period &&
      r.filed === filing.filed &&
      (r.start || null) === f.start,
  )
  return !!matches?.length && matches.every((r) => r.val === f.val)
}

// Preserve the original three-number flag, even when a fourth line accounts
// for the whole difference. The extra line is optional and independently checked.
export function ownershipLine(packet, facts) {
  const line = packet.ownership
  if (!line || !line.anchor || line.start !== null || line.val <= 0) return
  const { difference, tolerance } = numbers(packet)
  if (difference <= tolerance || difference !== line.val || !confirmed(packet, line, facts)) return
  return { amount: line.val, anchor: line.anchor }
}

// Independent verifier. Recompute using a different representation of the
// filing. Reject wrong periods, units, accessions, values, signs or quotations.
export function verify(packet, review, facts) {
  const { filing, items, currency, notes } = packet
  if (!review || review.accession !== filing.accession) throw Error('Wrong accession')
  const values = {}
  for (const [key, f] of Object.entries(items)) {
    if (!confirmed(packet, f, facts)) throw Error('SEC tie-out failed for ' + key)
    values[key] = f.val
  }
  const calc = numbers(packet)
  if (
    !Number.isSafeInteger(review.difference) ||
    review.difference !== values.assets - values.liabilities - values.equity
  )
    throw Error('Balance calculation failed')
  const note = notes[review.i]
  const quote = typeof review.quote === 'string' ? normalization(review.quote) : ''
  if (
    !Number.isInteger(review.i) ||
    !note ||
    quote.length < 20 ||
    quote.length > 190 ||
    quote.split(' ').length > 24 ||
    !note.text.includes(quote)
  )
    throw Error('Quote mismatch')
  if (
    typeof review.summary !== 'string' ||
    review.summary.length < 25 ||
    review.summary.length > 320 ||
    /\b(?:fraud\w*|manipulat\w*|criminal|guilty|illegal|scam|buy|sell|shorting|decept\w*|misconduct|embezzl\w*)\b|https?:|[<>$€£]|\d/i.test(
      review.summary,
    )
  )
    throw Error('Unpublishable commentary')
  return {
    ...filing,
    at: Date.now(),
    currency,
    values,
    ...calc,
    ownership: ownershipLine(packet, facts),
    followup: !!calc.reason,
    checks: Object.keys(values).length + 2,
    summary: review.summary,
    quote,
    section: note.section,
    anchor: note.anchor,
    cashStart: items.cash?.start,
    concepts: Object.fromEntries(Object.entries(items).map(([key, x]) => [key, x.tag])),
  }
}
