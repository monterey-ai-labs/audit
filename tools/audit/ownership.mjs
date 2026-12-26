// Looks in each flagged filing for the line that explains its balance gap.
// Needs the original filing as TICKER.htm and its company facts as TICKER.json.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { extract, ownershipLine } from './verify.mjs'

const [directory, filingsPath = 'filings.json'] = process.argv.slice(2)
const filings = JSON.parse(readFileSync(filingsPath, 'utf8'))
const lines = {}
for (const row of filings) {
  if (!(row.difference > row.tolerance) || row.ownership) continue
  if (!/^[A-Z][A-Z.-]{0,9}$/.test(row.ticker)) continue
  const path = join(directory, row.ticker)
  const packet = extract(row, readFileSync(path + '.htm', 'utf8'))
  const { cik, facts } = JSON.parse(readFileSync(path + '.json', 'utf8'))
  if (!packet || packet.sha !== row.sha || packet.currency !== row.currency || cik !== row.cik)
    throw Error('Source mismatch for ' + row.ticker)
  const line = ownershipLine(packet, facts)
  if (line && line.amount === row.difference) {
    lines[row.accession] = { ticker: row.ticker, sha: row.sha, ...line }
  }
}
writeFileSync('lines.json', JSON.stringify(lines, null, 1) + '\n')
