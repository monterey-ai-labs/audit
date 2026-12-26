// Needs OpenToken’s own server and database, which aren’t in this repo. Here to show how it works.
// A paired Mac grants plan access. The public-record tools and verifier
// execute only in a domain-restricted, nonpersistent cloud sandbox.
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { runCodex, filingAccount } from '../../server/codex.js'
import { sql, hash } from '../../hosted/db.js'
import { publish, close } from '../publish.mjs'
import { sandbox } from './sandbox.mjs'
import { MODEL } from './verify.mjs'
mkdirSync('.local/audit', { recursive: true })
const path = '.local/audit/state.json',
  now = Date.now()
const load = () => JSON.parse(readFileSync(path, 'utf8'))
const s = existsSync(path)
  ? load()
  : {
      started: now,
      history: [],
      next: 0,
      seen: [],
      screened: [],
      reviewed: [],
      verified: {},
      tokens: 0,
      spent: 0,
      errors: 0,
    }
const unique = (list, id) => {
  if (!list.includes(id)) list.push(id)
}
const persist = () => {
  writeFileSync(path + '.new', JSON.stringify(s), { mode: 0o600 })
  renameSync(path + '.new', path)
}
let writes = Promise.resolve()
function update(phase, active = '') {
  const at = Date.now()
  const all = Object.values(s.verified).sort((a, b) => b.at - a.at)
  const followups = all.filter((r) => r.followup)
  const counts = [s.screened.length, s.reviewed.length, all.length, followups.length, s.tokens]
  if (counts.some((n, i) => s.history.at(-1)?.[i + 1] !== n)) s.history.push([at, ...counts])
  if (s.history.length > 1200)
    s.history = [...s.history.slice(0, 800).filter((_, i) => i % 2 === 0), ...s.history.slice(800)]
  const rows = [...new Set([...all.slice(0, 90), ...followups.slice(0, 30)])].sort((a, b) => b.at - a.at)
  const report = {
    started: s.started,
    at,
    model: MODEL,
    phase,
    active,
    next: s.next,
    universe: s.universe || 0,
    screened: counts[0],
    reviewed: counts[1],
    verified: counts[2],
    followups: counts[3],
    tokens: s.tokens,
    rows,
    history: s.history.slice(),
    skipped: s.seen.filter((id) => !s.screened.includes(id)).length,
    cycle: s.cycle || 1,
  }
  persist()
  writes = writes.catch(() => {}).then(() => publish('audit', report))
  writes.catch(() => console.warn('Report write interrupted'))
  return writes
}
const wait = (phase, time = 900000) => {
  s.next = Date.now() + time
  return update(phase)
}
async function enabled() {
  const [r] =
    await sql`select m.auth='linked' and m.identity=${s.identity} and not r.paused as ok from research_reports r join members m on m.id=r.owner_id where r.id='audit'`
  return r?.ok
}
async function run() {
  const [prev] = await sql`select paused,updated from research_reports where id='audit'`
  if (prev?.paused || (s.next > now && !process.argv.includes('--now'))) return
  if (prev && !s.identity) throw Error('Use the original paired worker state.')
  const account = await filingAccount()
  const identity = hash('codex:' + account.email)
  if (s.identity && s.identity !== identity) throw Error('Account changed')
  const [member] =
    await sql`select id from members where identity=${identity} and provider='Codex' and auth='linked'`
  if (!member) {
    if (prev) await wait('Reconnect Codex')
    return
  }
  s.identity = identity
  if (!prev) {
    await update('Connecting')
  }
  await sql`update research_reports set owner_id=${member.id} where id='audit' and owner_id is null`
  if (!(await enabled())) return
  if (!account.models.includes(MODEL)) return wait('Waiting for GPT-6.3 Astra')
  const today = new Date().toISOString().slice(0, 10)
  if (s.day !== today) {
    s.day = today
    s.spent = 0
  }
  if (s.spent >= 250000 || !account.windows.length || account.windows.some((w) => w.usedPercent >= 80))
    return wait('Waiting for plan capacity', 3600000)
  s.next = 0
  await update('Starting cloud sandbox')
  await sandbox(async (remote) => {
    await update('Reading SEC directory')
    const prior = Object.fromEntries(Object.entries(s.verified).map(([id, r]) => [id, r.accession]))
    const batch = await remote('prepare', { seen: s.seen, prior, limit: 3 })
    if (batch.errors?.length) console.log('Source unavailable', batch.errors)
    s.universe = batch.universe
    if (!batch.examined.length) {
      if (batch.errors.length) throw Error('Public source unavailable')
      s.seen = []
      s.cycle = (s.cycle || 1) + 1
      return wait('Directory complete', 3600000)
    }
    for (const id of batch.examined) if (!batch.ready.some((f) => f.cik === id)) unique(s.seen, id)
    if (!batch.ready.length) return wait('No new comparable statements', 120000)
    const active = batch.ready.map((r) => r.ticker).join(' · ')
    for (const r of batch.ready) unique(s.screened, r.cik)
    await update('Opening filings', active)
    if (!(await enabled())) return wait('Paused', 0)
    let received = 0,
      actual,
      tool,
      phase = 'Reading footnotes'
    await update(phase, active)
    const answer = await runCodex({
      email: account.email,
      model: MODEL,
      instructions: batch.instructions,
      input: 'Review the selected filings in your cloud workspace. Return the requested JSON array.',
      signal: AbortSignal.timeout(180000),
      reportModel: (m) => {
        if (m !== MODEL) throw Error('Different model')
        actual = m
      },
      delta() {},
      filingTool: () =>
        (tool ??= remote('filings').then((data) => {
          phase = 'Checking balances'
          update(phase, active)
          return JSON.stringify(data)
        })),
      usage: (n) => {
        if (Number.isSafeInteger(n) && n > received) {
          s.tokens += n - received
          s.spent += n - received
          received = n
          update(phase, active)
        }
      },
    })
    console.log('Metered', actual, received, 'Used remote filings', !!tool)
    if (!tool || !actual || !received) throw Error('Missing review receipt')
    const reviews = JSON.parse(
      answer
        .trim()
        .replace(/^```(?:json)?/i, '')
        .replace(/```$/, ''),
    )
    if (!Array.isArray(reviews) || reviews.length > batch.ready.length || !reviews.length)
      throw Error('Invalid review count')
    for (const r of batch.ready)
      if (reviews.some((o) => o?.accession === r.accession)) unique(s.reviewed, r.cik)
    await update('Verifying sources', active)
    const { results, rejected } = await remote('verify', reviews)
    console.log(
      'Verified',
      results.map((r) => r.ticker),
      'Rejected',
      rejected,
    )
    for (const row of results) s.verified[row.cik] = row
    // Keep rejected source IDs for follow-up without publishing unverified text.
    s.rejected ||= {}
    for (const r of rejected) s.rejected[r.ticker] = { ...r, at: Date.now() }
    for (const r of results) delete s.rejected[r.ticker]
    for (const r of batch.ready) unique(s.seen, r.cik)
    s.errors = 0
    await wait('Waiting for next batch', s.seen.length < 9 ? 45000 : 900000)
  })
}
// The hosted database uses transaction pooling. Session advisory locks
// would belong to a pooled connection, not this worker.
const holder = randomUUID()
let acquired = false
try {
  if (s.next <= now || process.argv.includes('--now')) {
    const grant =
      await sql`insert into research_lease(id,holder,expires) values('audit',${holder},now()+interval '12 minutes')
 on conflict(id) do update set holder=excluded.holder,expires=excluded.expires where research_lease.expires<=now() returning id`
    if (grant.length) {
      acquired = true
      await run()
    }
  }
} catch (e) {
  console.error(new Date().toISOString(), e.message.slice(0, 420))
  if (acquired && s.identity) {
    s.errors++
    await wait('Retry scheduled', Math.min(3600000, 60000 * 2 ** Math.min(s.errors, 6))).catch(() => {})
  }
  process.exitCode = 1
} finally {
  await writes.catch(() => {})
  if (acquired) await sql`delete from research_lease where id='audit' and holder=${holder}`.catch(() => {})
  await close()
}
