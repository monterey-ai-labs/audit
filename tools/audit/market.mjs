// Import a snapshot from Stock Analysis historical price tables saved as
// spy.html, jpm.html, etc. This runs separately from the SEC-only worker.
import { parseDocument } from 'htmlparser2'
import { findAll, textContent } from 'domutils'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

export const priceSource = (ticker) =>
  'https://stockanalysis.com/' +
  (ticker === 'SPY' ? 'etf/' : 'stocks/') +
  ticker.toLowerCase() +
  '/history/'

export function history(html, ticker) {
  const document = parseDocument(html)
  const title = findAll((e) => e.name === 'title', document.children)
    .map(textContent)
    .join(' ')
  if (!title.includes('(' + ticker + ')') && !title.startsWith(ticker + ' '))
    throw Error('Check symbol ' + ticker)
  const rows = findAll((e) => e.name === 'tr', document.children).map((tr) =>
    tr.children.filter((el) => ['th', 'td'].includes(el.name)).map((el) => textContent(el).trim()),
  )
  if (rows[0]?.[0] !== 'Date' || rows[0][5] !== 'Adj. Close') throw Error('Missing adjusted close')
  const canonical = findAll((e) => e.name === 'link' && e.attribs.rel === 'canonical', document.children)[0]
    ?.attribs.href
  const fund = canonical?.includes('/etf/') ?? false
  const prices = new Map()
  const trading = new Map()
  const number = (s) => Number(s?.replaceAll(',', ''))
  for (const [date, , , , close, price, , volume] of rows.slice(1).reverse()) {
    const day = new Date(date + ' UTC').toISOString().slice(0, 10)
    const value = number(price)
    if (!Number.isFinite(value) || value <= 0 || prices.has(day)) throw Error('Check price on ' + day)
    prices.set(day, value)
    if (rows[0][4] === 'Close' && rows[0][7] === 'Volume')
      trading.set(day, { close: number(close), volume: number(volume) })
  }
  return { prices, trading, fund }
}

export const closes = (html, ticker) => history(html, ticker).prices

export function windowFor(market, stock, filed) {
  const calendar = [...market.keys()].sort()
  // Require the filing date itself so a truncated price history can't move the start.
  const first = calendar.indexOf(filed) + 1
  const dates = calendar.slice(first, first + 21)
  if (!first || dates.length !== 21 || dates.some((day) => !stock.has(day))) return
  // If a date is missing from SPY, don't silently advance to day 21.
  if ([...stock.keys()].some((day) => day > filed && day <= dates[20] && !market.has(day))) return
  const returns = (series) => dates.map((day) => +(series.get(day) / series.get(dates[0]) - 1).toFixed(8))
  return { dates, stock: returns(stock), market: returns(market) }
}

if (import.meta.main) {
  const [directory, filingsPath = 'filings.json'] = process.argv.slice(2)
  const path = 'prices.json'
  const prices = JSON.parse(readFileSync(path, 'utf8'))
  const filings = JSON.parse(readFileSync(filingsPath, 'utf8'))
  const read = (ticker) =>
    closes(readFileSync(join(directory, ticker.toLowerCase() + '.html'), 'utf8'), ticker)
  const market = read('SPY')
  for (const { ticker, accession, filed } of filings) {
    if (!/^[A-Z][A-Z.-]{0,9}$/.test(ticker) || !/^\d{10}-\d{2}-\d{6}$/.test(accession)) continue
    if (!existsSync(join(directory, ticker.toLowerCase() + '.html'))) {
      console.warn('Missing', priceSource(ticker))
      continue
    }
    const data = windowFor(market, read(ticker), filed)
    if (!data) {
      console.warn('Incomplete window', ticker, filed)
      continue
    }
    prices[accession] = { ticker, filed, ...data }
  }
  writeFileSync(path, JSON.stringify(prices) + '\n')
}
