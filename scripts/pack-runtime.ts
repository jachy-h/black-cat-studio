import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { buildRuntime } from './build-runtime.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const { values } = parseArgs({
  options: { project: { type: 'string' } },
})
const scratch = mkdtempSync(join(tmpdir(), 'black-cat-runtime-'))
const staging = join(scratch, 'package')
const out = join(root, 'artifacts')

try {
  await buildRuntime(join(staging, 'runtime-dist'), values.project)
  for (const file of ['package.json', 'README.md']) copyFileSync(join(root, file), join(staging, file))

  mkdirSync(out, { recursive: true })
  const result = execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', [
    'pack', '--offline', '--ignore-scripts', '--json', '--pack-destination', out,
  ], { cwd: staging, encoding: 'utf8', env: { ...process.env, npm_config_cache: join(scratch, 'npm-cache') } })
  const [{filename}] = JSON.parse(result) as [{ filename: string }]
  process.stdout.write(`\nRuntime package: ${join(out, filename)}\n`)
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
