// All requests go to the public agencies below. One queue, no credentials,
// no URL or network instructions taken from document text or model output.
import { setTimeout as delay } from 'node:timers/promises'
import { createHash } from 'node:crypto'
import { gzipSync, gunzipSync } from 'node:zlib'
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { parseDocument } from 'htmlparser2'
import { findAll, textContent } from 'domutils'
export const base = '.local/audit'
const cache = base + '/cache'
// The SEC asks every script to say who runs it, for example "Jane Doe jane@example.com".
const agent = process.env.SEC_USER_AGENT
if (!agent) throw Error('Set SEC_USER_AGENT to your name and contact address')
export const digest = (s) => createHash('sha256').update(s).digest('hex')
let next = 0
export async function get(url, fresh = false) {
  const { protocol, host } = new URL(url)
  if (
    protocol !== 'https:' ||
    !['www.sec.gov', 'data.sec.gov', 'find-and-update.company-information.service.gov.uk'].includes(host)
  )
    throw Error('Unexpected source')
  mkdirSync(cache, { recursive: true })
  const path = cache + '/' + digest(url) + '.gz'
  if (!fresh && existsSync(path) && Date.now() - statSync(path).mtimeMs < 6 * 3600000)
    return gunzipSync(readFileSync(path)).toString()
  await delay(Math.max(0, next - Date.now()))
  next = Date.now() + 600
  const r = await fetch(url, {
    headers: { 'User-Agent': agent, 'Accept-Encoding': 'gzip, deflate' },
    signal: AbortSignal.timeout(35000),
    redirect: 'error',
  })
  if (!r.ok) throw Error('Public records HTTP ' + r.status)
  const data = await r.text()
  if (data.length > 50e6 || data.length < 100) throw Error('Unexpected document size')
  writeFileSync(path + '.tmp', gzipSync(data, { level: 2 }))
  renameSync(path + '.tmp', path)
  return data
}
const sec = (s) => 'https://data.sec.gov/' + s
const cikKey = (cik) => 'CIK' + String(cik).padStart(10, '0') + '.json'
export async function universe() {
  const data = JSON.parse(await get('https://www.sec.gov/files/company_tickers_exchange.json')).data
  const byCik = new Map()
  for (const [cik, company, ticker, exchange] of data) {
    if (!Number.isInteger(cik) || !ticker || !company) continue
    if (!byCik.has(cik)) byCik.set(cik, { cik, company, ticker, exchange })
  }
  if (byCik.size < 1000) throw Error('Incomplete directory')
  return [...byCik.values()]
}
export async function latest(issuer) {
  const sub = JSON.parse(await get(sec('submissions/' + cikKey(issuer.cik))))
  if (+sub.cik !== issuer.cik) throw Error('Source identifier mismatch')
  const list = sub.filings.recent
  const idx = list.form.findIndex(
    (form, i) =>
      /^(?:10-[KQ]|20-F)(?:\/A)?$/.test(form) &&
      list.isInlineXBRL[i] &&
      /\.html?$/i.test(list.primaryDocument[i]),
  )
  if (idx < 0) return null
  const accession = list.accessionNumber[idx],
    doc = list.primaryDocument[idx]
  if (!/^\d{10}-\d{2}-\d{6}$/.test(accession) || !/^[-_.a-zA-Z0-9]+\.html?$/.test(doc))
    throw Error('Invalid EDGAR accession')
  return {
    ...issuer,
    company: sub.name,
    form: list.form[idx],
    filed: list.filingDate[idx],
    period: list.reportDate[idx],
    accession,
    url:
      'https://www.sec.gov/Archives/edgar/data/' +
      issuer.cik +
      '/' +
      accession.replaceAll('-', '') +
      '/' +
      doc,
  }
}
export async function factsOf(cik, fresh = false) {
  const url = sec('api/xbrl/companyfacts/' + cikKey(cik))
  const data = JSON.parse(await get(url, fresh))
  // EDGAR also returns zero-padded strings for some issuers.
  if (!/^\d{1,10}$/.test(String(data.cik)) || Number(data.cik) !== cik || !data.facts)
    throw Error('Company facts identifier mismatch')
  return data.facts
}
// Pre-matched issuers are checked again against both name and registered
// company number. The registry is an identity check only.
const uk = {
  313807: '00102498',
  1306965: '04366849',
  901832: '02723534',
  1089113: '00617987',
  1131399: '03888792',
  217410: '00041424',
  863064: '00719885',
  1303523: '03407696',
  929869: '00077536',
}
export async function registryOf({ cik, company }) {
  const id = uk[cik]
  if (!id) return
  const url = 'https://find-and-update.company-information.service.gov.uk/company/' + id
  const dom = parseDocument(await get(url))
  const name = textContent(findAll((o) => o.name === 'h1', dom.children)).trim()
  const key = (n) =>
    n
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .replace('PUBLICLIMITEDCOMPANY', 'PLC')
  if (
    key(name) !== key(company) ||
    !textContent(dom)
      .replace(/\s/g, '')
      .includes('Companynumber' + id)
  )
    return
  return { name: name + ' · ' + id, url }
}
