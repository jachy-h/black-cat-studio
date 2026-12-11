import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'

const { chromium } = await import(process.env.BLACK_CAT_PLAYWRIGHT || 'playwright')
const browser = await chromium.launch({ channel: process.env.BLACK_CAT_BROWSER || 'chrome' })
const origin = process.env.BLACK_CAT_URL || 'http://127.0.0.1:5173'
const screenshots = new URL('../artifacts/landing/', import.meta.url)
await mkdir(screenshots, { recursive: true })
const errors = []
const layouts = [[1440, 900], [1024, 900], [768, 1024], [390, 844], [320, 720]]

try {
  for (const [width, height] of layouts) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce', hasTouch: width <= 390 })
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(origin)
    await page.locator('#cat [data-part=Body]').waitFor()
    await page.evaluate(() => document.fonts.ready)
    assert.ok(await page.getByRole('heading', { level: 1 }).isVisible())
    assert.equal(await page.getByRole('button', { name: '继续播放' }).isVisible(), true)
    const dimensions = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      controls: [...document.querySelectorAll('[data-move]')].map(control => control.getBoundingClientRect().height),
      stage: document.querySelector('#cat').getBoundingClientRect().toJSON(),
    }))
    assert.ok(dimensions.scroll <= width, `horizontal scroll at ${width}px`)
    assert.ok(dimensions.controls.every(value => value >= 44), `touch target at ${width}px`)
    assert.ok(dimensions.stage.width > 200 && dimensions.stage.height > 150)
    await page.screenshot({ path: new URL(`${width}.png`, screenshots).pathname, fullPage: true })
    if (width === 1440) {
      await page.keyboard.press('Tab')
      assert.equal(await page.evaluate(() => document.activeElement.textContent), '跳到主要内容')
      await page.getByRole('link', { name: '试试小黑猫' }).click()
      assert.equal(new URL(page.url()).hash, '#usage')
      assert.ok(await page.getByRole('heading', { name: /把小黑猫带进/ }).isVisible())
      await page.locator('#actions').focus()
      await page.keyboard.press('Tab')
      assert.equal(await page.evaluate(() => document.activeElement.dataset.move), 'idle')
      await page.keyboard.press('Tab')
      await page.keyboard.press('Enter')
      await page.locator('[data-player][data-state=sit]').waitFor()
    }
    if (width === 390) {
      await page.getByRole('link', { name: '试试小黑猫' }).tap()
      assert.equal(new URL(page.url()).hash, '#usage')
      assert.ok(await page.locator('#usage-title').isVisible())
      await page.getByRole('button', { name: '跳跃', exact: true }).tap()
      await page.locator('[data-player][data-state=jump]').waitFor()
    }
    await page.close()
  }

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  page.on('pageerror', error => errors.push(error.message))
  await page.clock.install()
  await page.goto(origin)
  const player = page.locator('[data-player]')
  const stage = page.locator('#cat')
  const click = id => page.locator(`button[data-move="${id}"]`).click()
  await stage.locator('[data-part=Head]').waitFor()
  const still = await stage.innerHTML()
  await page.clock.runFor(900)
  assert.equal(await stage.innerHTML(), still, 'reduced-motion preference starts paused')
  assert.equal(await page.locator('button[data-move]').count(), 18)
  for (const [id, label] of [['push', '慢慢推'], ['spin-push', '推东西'], ['run', '奔跑'], ['hug-star', '抱星星']]) {
    assert.equal(await page.getByRole('button', { name: label, exact: true }).getAttribute('data-move'), id)
  }

  for (const state of ['sit', 'hug-star', 'upright', 'lie', 'sleep', 'push', 'spin-push', 'run', 'walk', 'crouch', 'idle', 'jump']) {
    await click(state)
    await page.clock.runFor(state === 'hug-star' ? 3400 : state === 'jump' ? 310 : 2800)
    assert.equal(await player.getAttribute('data-state'), state, state)
    if (state === 'hug-star') await stage.locator('[data-part=Star]').waitFor()
    else assert.equal(await stage.locator('[data-part=Star]').count(), 0, state)
    if (state === 'push') await stage.locator('[data-part=PushCrate]').waitFor()
    else assert.equal(await stage.locator('[data-part=PushCrate]').count(), 0, state)
    if (state === 'spin-push') await stage.locator('[data-part=Whirl]').waitFor()
    else assert.equal(await stage.locator('[data-part=Whirl]').count(), 0, state)
  }
  await page.clock.runFor(1600)
  assert.equal(await player.getAttribute('data-state'), 'idle', 'jump returns to idle')
  assert.equal(await stage.locator('[data-part=Star]').count(), 0, 'hug-star leaves the star behind')

  for (const id of ['wave', 'stretch', 'blink', 'tail-swing', 'look-around', 'head-tilt']) {
    await click(id)
    for (let elapsed = 0; elapsed < 3500 && await player.getAttribute('data-gesture') !== id; elapsed += 50) {
      await page.clock.runFor(50)
    }
    assert.equal(await player.getAttribute('data-gesture'), id, `plays ${id} from its required pose`)
    const first = await stage.innerHTML()
    await page.clock.runFor(id === 'blink' ? 1045 : 450)
    assert.notEqual(await stage.innerHTML(), first, `changes the drawing during ${id}`)
  }

  await click('sleep')
  await page.clock.runFor(480)
  await click('jump')
  await page.clock.runFor(250)
  await click('run')
  await page.clock.runFor(3800)
  assert.equal(await player.getAttribute('data-state'), 'run', 'latest choice wins after rapid switches')
  await stage.locator('[data-part=FrontLegNear]').waitFor()
  assert.equal(await stage.locator('[data-part=Whirl], [data-part=PushCrate]').count(), 0)
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  const paused = await stage.innerHTML()
  await page.clock.runFor(1000)
  assert.equal(await stage.innerHTML(), paused)
  await page.getByRole('button', { name: '继续播放' }).click()
  await page.clock.runFor(255)
  assert.notEqual(await stage.innerHTML(), paused)
  await page.getByRole('button', { name: '复位' }).click()
  await page.clock.runFor(1300)
  assert.equal(await player.getAttribute('data-state'), 'idle')
  assert.equal(await stage.locator('[data-part=Whirl]').count(), 0)
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '打开工作台' }).click()
  await page.getByRole('heading', { name: '角色画布' }).waitFor()
  assert.match(new URL(page.url()).pathname, /\/studio\.html$/)
  assert.deepEqual(errors, [])
  console.log('Landing passed: all 18 actions, rapid switches, pause/resume/reset, reduced motion, keyboard, 5 widths, usage entry, studio entry.')
} finally {
  await browser.close()
}
