import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = new URL('../', import.meta.url)
const version = JSON.parse(await readFile(new URL('package.json', root), 'utf8')).version
const archive = fileURLToPath(new URL(`artifacts/jachy-black-cat-${version}.tgz`, root))
const consumer = await mkdtemp(join(tmpdir(), 'black-cat-consumer-'))
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'

try {
  await writeFile(join(consumer, 'package.json'), JSON.stringify({ name: 'black-cat-consumer', private: true, type: 'module' }))
  execFileSync(npm, ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', archive], {
    cwd: consumer, stdio: 'inherit', env: { ...process.env, npm_config_cache: join(consumer, 'npm-cache') },
  })
  const lock = JSON.parse(await readFile(join(consumer, 'package-lock.json'), 'utf8'))
  assert.deepEqual(Object.keys(lock.packages), ['', 'node_modules/@jachy/black-cat'])

  await writeFile(join(consumer, 'consumer.mjs'), `
    import assert from 'node:assert/strict'
    import { createBlackCat } from '@jachy/black-cat'
    const cat = createBlackCat({ initialState: 'sleep' })
    const other = createBlackCat()
    assert.deepEqual(cat.size, [320,260])
    assert.deepEqual(cat.anchor, [160,207])
    assert.equal(cat.play('run'),true)
    assert.equal(cat.destination,'run')
    for(let index=0;index<180;index++) cat.advance(16.67)
    assert.equal(cat.state,'run')
    assert.equal(other.state,'idle')
    assert.match(cat.svg(), /data-part="FrontLegNear"/)
    assert.doesNotMatch(cat.svg(), /data-part="(?:Whirl|PushCrate)"/)
    assert.equal(cat.play('push'),true)
    cat.advance(2200)
    assert.equal(cat.state,'push')
    assert.match(cat.svg(), /data-part="PushCrate"/)
    assert.equal(cat.play('spin-push'),true)
    cat.advance(2200)
    assert.equal(cat.state,'spin-push')
    assert.match(cat.svg(), /data-part="Whirl"/)
    assert.doesNotMatch(cat.svg(), /data-part="PushCrate"/)
    assert.equal(cat.play('hug-star'),true)
    cat.advance(2400)
    assert.equal(cat.state,'hug-star')
    assert.match(cat.svg(), /data-part="Star"/)
    assert.equal(cat.play('idle'),true)
    cat.advance(2400)
    assert.equal(cat.state,'idle')
    assert.doesNotMatch(cat.svg(), /data-part="Star"/)
    assert.equal(cat.setExpression('curious'),true)
    assert.equal(other.play('stretch'),true)
    assert.equal(cat.play('missing'),false)
    assert.match(cat.error,/missing/)
    assert.throws(()=>cat.advance(Infinity),RangeError)
  `)
  execFileSync(process.execPath, ['consumer.mjs'], { cwd: consumer, stdio: 'inherit' })

  await writeFile(join(consumer, 'consumer.ts'), `
    import { createBlackCat, mountBlackCat, type MountedBlackCat } from '@jachy/black-cat'
    const cat: MountedBlackCat = mountBlackCat('#cat')
    cat.play('jump')
    cat.destroy()
    createBlackCat({ initialState: 'idle' }).advance(16)
  `)
  execFileSync(process.execPath, [
    fileURLToPath(new URL('node_modules/typescript/bin/tsc', root)), '--noEmit', '--strict', '--target', 'ES2022',
    '--module', 'NodeNext', '--lib', 'ES2022,DOM', 'consumer.ts',
  ], { cwd: consumer, stdio: 'inherit' })

  if (process.argv.includes('--browser')) {
    const runtime = await readFile(join(consumer, 'node_modules/@jachy/black-cat/runtime-dist/index.js'))
    await verifyBrowser(runtime)
  }
  process.stdout.write('Installed runtime package passed the independent consumer checks.\n')
} finally {
  await rm(consumer, { recursive: true, force: true })
}

async function verifyBrowser(runtime) {
  const { chromium } = await import(process.env.BLACK_CAT_PLAYWRIGHT || 'playwright')
  const browser = await chromium.launch({ channel: process.env.BLACK_CAT_BROWSER || 'chrome', headless: true })
  const server = createServer((request, response) => {
    if (request.url === '/runtime.js') {
      response.setHeader('content-type', 'text/javascript')
      response.end(runtime)
      return
    }
    response.setHeader('content-type', 'text/html; charset=utf-8')
    response.end(`<!doctype html>
      <div id="cat" style="width:180px"><span>Keep me</span></div><div id="other"></div>
      <script type="importmap">{"imports":{"@jachy/black-cat":"/runtime.js"}}</script>
      <script type="module">
        import {mountBlackCat} from '@jachy/black-cat'
        window.cat = mountBlackCat('#cat', { initialState:'sit', autoplay:false })
        window.other = mountBlackCat(document.querySelector('#other'), { autoplay:false })
        window.cat.play('run')
        window.cat.resume()
      </script>`)
  })
  try {
    const opened = once(server, 'listening')
    server.listen(0, '127.0.0.1')
    await opened
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`http://127.0.0.1:${server.address().port}/`)
    await page.waitForFunction(() => window.cat?.state === 'run' && window.cat.element.querySelector('[data-part="FrontLegNear"]'))
    const properties = await page.evaluate(() => ({
      width: window.cat.element.getBoundingClientRect().width,
      other: window.other.state,
      independentClips: window.cat.element.querySelector('clipPath').id !== window.other.element.querySelector('clipPath').id,
    }))
    assert.deepEqual(properties, { width:180, other:'idle', independentClips:true })
    await page.evaluate(() => {
      window.cat.pause()
      window.cat.play('idle')
      window.cat.advance(1600)
      if (window.cat.state !== 'idle' || window.cat.element.querySelector('[data-part="Whirl"]')) throw new Error('Paused advance did not update the mounted SVG.')
      window.cat.destroy()
      window.other.destroy()
    })
    assert.equal(await page.locator('svg').count(), 0)
    assert.equal(await page.locator('#cat').textContent(), 'Keep me')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (server.listening) await new Promise(resolve => server.close(resolve))
  }
}
