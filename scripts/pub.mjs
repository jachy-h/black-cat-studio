import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const root = fileURLToPath(new URL('../', import.meta.url))
const packageFile = join(root, 'package.json')
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const bumpTypes = new Set(['patch', 'minor', 'major', 'none'])
const explicitVersion = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    bump: { type: 'string' },
    tag: { type: 'string', default: 'latest' },
    'dry-run': { type: 'boolean', default: false },
    'skip-tests': { type: 'boolean', default: false },
    'skip-build': { type: 'boolean', default: false },
    'allow-dirty': { type: 'boolean', default: false },
    help: { type: 'boolean', default: false, short: 'h' },
  },
})

if (values.help) {
  process.stdout.write(`用法：npm run pub [-- <patch|minor|major|x.y.z|none>] [选项]

依次执行：检查工作区和 npm 登录 → 测试 → 构建（宣传页/工作台 + 运行时）→ 更新版本 → 发布。

位置参数：
  patch|minor|major  版本递增方式，默认 patch
  x.y.z              直接指定版本，例如 0.4.0 或 1.0.0-beta.1
  none               不递增，发布当前版本

选项：
  --bump <类型>      与位置参数等价
  --tag <tag>        npm dist-tag，默认 latest
  --dry-run          完整走一遍但不真正发布，结束后还原版本号
  --skip-tests       跳过测试
  --skip-build       跳过构建
  --allow-dirty      允许工作区存在未提交改动
  -h, --help         显示帮助
`)
  process.exit(0)
}

const bump = positionals[0] ?? values.bump ?? 'patch'
const dryRun = values['dry-run']

if (!bumpTypes.has(bump) && !explicitVersion.test(bump)) {
  fail(`无效的版本参数：${bump}（可用 patch、minor、major、x.y.z 或 none）`)
}

if (positionals.length > 1) {
  fail(`多余的参数：${positionals.slice(1).join(' ')}`)
}

const pkg = JSON.parse(readFileSync(packageFile, 'utf8'))
const originalManifest = readFileSync(packageFile, 'utf8')

step('检查工作区')
if (!values['allow-dirty']) {
  const status = output('git', ['status', '--porcelain'])
  if (status) {
    fail(`工作区有未提交的改动，请先提交或加上 --allow-dirty 跳过检查：\n${status}`)
  }
  done('工作区干净')
} else {
  done('已跳过工作区检查')
}

if (!dryRun) {
  step('检查 npm 登录状态')
  let user
  try {
    user = output(npm, ['whoami'])
  } catch {
    fail('未登录 npm，请先执行 npm login（或配置 NPM_TOKEN）')
  }
  done(`已登录：${user}`)
}

if (bump === 'none') {
  step(`检查 ${pkg.name}@${pkg.version} 是否已发布`)
  let published
  try {
    published = output(npm, ['view', `${pkg.name}@${pkg.version}`, 'version'])
  } catch {
    published = ''
  }
  if (published === pkg.version) {
    fail(`${pkg.name}@${pkg.version} 已存在于 npm，请用 patch、minor、major 或指定新版本号`)
  }
  done('当前版本尚未发布')
}

if (!values['skip-tests']) {
  step('运行测试')
  run(npm, ['test'])
  done('测试通过')
}

if (!values['skip-build']) {
  step('构建宣传页和工作台')
  run(npm, ['run', 'build'])
  step('构建 npm 运行时')
  run(process.execPath, [join(root, 'scripts/build-runtime.ts')])
  done('构建完成')
}

let versionChanged = false
try {
  if (bump !== 'none') {
    step(`更新版本（${bump}）`)
    run(npm, ['version', bump, '--no-git-tag-version', '--allow-same-version'])
    versionChanged = true
    done(`版本：${pkg.version} → ${readVersion()}`)
  }

  const version = readVersion()
  step(dryRun ? `预演发布 ${pkg.name}@${version}` : `发布 ${pkg.name}@${version}`)
  const args = ['publish', '--tag', values.tag]
  if (dryRun) args.push('--dry-run')
  run(npm, args)

  if (dryRun) {
    writeFileSync(packageFile, originalManifest)
    versionChanged = false
    done('预演完成，未真正发布，版本号已还原')
  } else {
    done(`已发布 ${pkg.name}@${version}`)
    process.stdout.write(`\n下一步：提交版本变更并打 tag\n  git add package.json && git commit -m "release: ${version}" && git tag v${version}\n`)
  }
} catch (error) {
  if (versionChanged) {
    writeFileSync(packageFile, originalManifest)
    process.stderr.write(`\n已还原 ${pkg.name} 的版本号，package.json 未改动。\n`)
  }
  fail(error.message)
}

function step(message) {
  process.stdout.write(`\n› ${message}\n`)
}

function done(message) {
  process.stdout.write(`  ✓ ${message}\n`)
}

function fail(message) {
  process.stderr.write(`\n✗ ${message}\n`)
  process.exit(1)
}

function run(command, args) {
  execFileSync(command, args, { cwd: root, stdio: 'inherit' })
}

function output(command, args) {
  return execFileSync(command, args, { cwd: root, encoding: 'utf8' }).trim()
}

function readVersion() {
  return JSON.parse(readFileSync(packageFile, 'utf8')).version
}
