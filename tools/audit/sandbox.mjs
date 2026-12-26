import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { writeFileSync } from 'node:fs'
import { build } from 'esbuild'
const directory = '.local/audit/'
const run = promisify(execFile)
async function cli(...args) {
  const env = Object.fromEntries(['PATH', 'HOME', 'USER', 'LANG', 'TMPDIR'].map((k) => [k, process.env[k]]))
  const { stdout } = await run('vercel', ['sandbox', ...args], { timeout: 150000, env, maxBuffer: 2e6 })
  return stdout.trim()
}
export async function sandbox(callback) {
  await build({
    entryPoints: ['tools/audit/review.mjs'],
    format: 'esm',
    platform: 'node',
    target: 'node22',
    bundle: true,
    outfile: directory + 'worker.mjs',
  })
  const id = await cli(
    'create',
    '--non-persistent',
    '--timeout',
    '9m',
    '--project',
    process.env.VERCEL_PROJECT,
    '--allowed-domain',
    'www.sec.gov',
    '--allowed-domain',
    'data.sec.gov',
    '--allowed-domain',
    'find-and-update.company-information.service.gov.uk',
    '--tag',
    'project=audit',
  )
  if (!/^[A-Za-z0-9_-]{4,120}$/.test(id)) throw Error('Sandbox unavailable')
  console.log(new Date().toISOString(), 'Sandbox', id)
  const upload = (file) => cli('cp', directory + file, id + ':/vercel/' + file)
  try {
    await upload('worker.mjs')
    return await callback(async (step, data) => {
      if (data) {
        const file = step === 'verify' ? 'answer.json' : 'input.json'
        writeFileSync(directory + file, JSON.stringify(data), { mode: 0o600 })
        await upload(file)
      }
      const out = await cli('exec', id, 'node', '/vercel/worker.mjs', step)
      const result = out.split('\n').find((s) => s.startsWith('RESULT '))
      if (!result) throw Error('No cloud result')
      return JSON.parse(result.slice(7))
    })
  } finally {
    await cli('stop', id).catch(() => {})
  }
}
