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
    const contact = cat.getAttachmentPoint('push-contact')
    assert.equal(contact.visible, true)
    assert.deepEqual(contact.matrix.slice(0, 4), [1, 0, 0, 1])
    assert.equal(other.getAttachmentPoint('push-contact').visible, false)
    assert.deepEqual(other.getAttachmentPoint('ground').matrix.slice(4), other.anchor)
    assert.throws(() => other.getAttachmentPoint('missing'), RangeError)
    const sitting = createBlackCat()
    const head = sitting.getAttachmentPoint('head-top')
    sitting.play('sit')
    sitting.advance(200)
    assert.notDeepEqual(sitting.getAttachmentPoint('head-top').matrix, head.matrix)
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
    import { createBlackCat, mountBlackCat, type AttachmentPoint, type MountedBlackCat } from '@jachy/black-cat'
    const cat: MountedBlackCat = mountBlackCat('#cat')
    cat.play('jump')
    const ball = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
    const detach = cat.attach('push-contact', ball, { layer: 'front' })
    detach()
    cat.destroy()
    const player = createBlackCat({ initialState: 'idle' })
    player.advance(16)
    const point: AttachmentPoint = player.getAttachmentPoint('ground')
    const drawing = document.createElement('canvas').getContext('2d')
    if (point.visible) drawing?.transform(...point.matrix)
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
    })
    await verifyAttachments(page)
    await page.evaluate(() => {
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

async function verifyAttachments(page) {
  await page.evaluate(() => {
    const { cat, other } = window
    const shape = tag => document.createElementNS('http://www.w3.org/2000/svg', tag)
    const require = (ok, message) => { if (!ok) throw new Error(message) }
    const ball = shape('circle')
    ball.setAttribute('cx', '17')
    ball.setAttribute('r', '18')
    let clicks = 0
    ball.addEventListener('click', () => clicks++)
    const detach = cat.attach('push-contact', ball)
    const group = ball.parentNode
    const body = () => cat.element.querySelector('[data-part="Body"]')
    const visible = () => group.getAttribute('display') !== 'none'
    const verifyContact = () => {
      const point = cat.getAttachmentPoint('push-contact')
      require(point.visible === visible(), 'DOM and sampled contact visibility differ')
      if (!point.visible) return
      const origin = new DOMPoint(0, 0).matrixTransform(group.getScreenCTM())
      const expected = new DOMPoint(...point.matrix.slice(4)).matrixTransform(cat.element.getScreenCTM())
      require(Math.hypot(origin.x - expected.x, origin.y - expected.y) < 0.01, 'Contact does not scale with the viewBox')
      const paw = cat.element.querySelector('[data-part="FrontLegNear"] path')
      const ballEdge = new DOMPoint(-0.8, 0).matrixTransform(group.getScreenCTM())
      require(paw.isPointInFill(ballEdge.matrixTransform(paw.getScreenCTM().inverse())), 'Ball edge does not meet the paw')
    }
    require(!visible(), 'Ball is visible before the action')
    require(ball.compareDocumentPosition(body()) & Node.DOCUMENT_POSITION_FOLLOWING, 'Ball must draw behind the body')

    const hat = shape('g')
    cat.attach('head-top', hat)
    require(body().compareDocumentPosition(hat) & Node.DOCUMENT_POSITION_FOLLOWING, 'Hat must draw above the body')
    const marker = shape('g')
    cat.attach('ground', marker, { layer: 'front' })
    require(hat.compareDocumentPosition(marker) & Node.DOCUMENT_POSITION_FOLLOWING, 'Layer override or insertion order failed')
    const idleHat = hat.parentNode.getAttribute('transform')

    cat.play('spin-push')
    cat.advance(300)
    require(!visible(), 'Ball is visible before contact')
    cat.play('idle')
    for (let time = 0; time < 560; time += 5) {
      cat.advance(5)
      require(!visible(), 'Interrupted entrance flashed the ball')
    }
    cat.play('spin-push')
    for (let time = 0; time < 580; time += 5) {
      cat.advance(5)
      verifyContact()
    }
    require(visible(), 'The loop must hold the ball')
    require(hat.parentNode.getAttribute('transform') !== idleHat, 'Hat did not follow the head')
    require(ball.parentNode === group && ball.isConnected && !other.element.contains(ball), 'The original ball must survive redraws')
    ball.dispatchEvent(new Event('click'))
    require(clicks === 1, 'The ball lost its event listener')
    cat.play('idle')
    require(visible(), 'Contact should persist into the beginning of the exit')
    for (let time = 0; time < 550; time += 5) {
      cat.advance(5)
      verifyContact()
    }
    require(!visible(), 'Ball remained visible after release')
    window.autoAttachment = { ball, group, detach }
    cat.play('spin-push')
    cat.resume()
  })
  await page.waitForFunction(() => {
    const { cat, autoAttachment: { group } } = window
    return cat.state === 'spin-push' && group.getAttribute('display') !== 'none'
  })
  await page.evaluate(() => {
    const { cat, other, autoAttachment: { ball, group, detach } } = window
    cat.pause()
    const current = new DOMPoint(...cat.getAttachmentPoint('push-contact').matrix.slice(4))
    const rendered = new DOMPoint(group.transform.baseVal.getItem(0).matrix.e, group.transform.baseVal.getItem(0).matrix.f)
    if (Math.hypot(current.x - rendered.x, current.y - rendered.y) >= 0.01) throw new Error('Autoplay did not update the attachment in sync')
    other.attach('ground', ball)
    detach()
    detach()
    if (!other.element.contains(ball) || cat.element.contains(ball)) throw new Error('Reattaching the node did not transfer ownership')
    other.destroy()
    if (ball.parentNode) throw new Error('Destroy did not detach the prop')
  })
}
