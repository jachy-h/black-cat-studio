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
    assert.ok(await page.getByRole('button', { name: '朝左', pressed: false }).isVisible())
    const dimensions = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      controls: [...document.querySelectorAll('[data-move], .transport button')].map(control => control.getBoundingClientRect().height),
      lastControl: document.querySelector('#playback').getBoundingClientRect().right,
      transportEdge: document.querySelector('.transport').getBoundingClientRect().right,
      stage: document.querySelector('#cat').getBoundingClientRect().toJSON(),
    }))
    assert.ok(dimensions.scroll <= width, `horizontal scroll at ${width}px`)
    assert.ok(dimensions.controls.every(value => value >= 44), `touch target at ${width}px`)
    assert.ok(dimensions.lastControl <= dimensions.transportEdge, `playback controls fit at ${width}px`)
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
      await page.getByRole('button', { name: '朝左', pressed: false }).tap()
      assert.equal(await page.locator('#cat-character').getAttribute('transform'), 'matrix(-1 0 0 1 320 0)')
      await page.getByRole('link', { name: '试试小黑猫' }).tap()
      assert.equal(new URL(page.url()).hash, '#usage')
      assert.ok(await page.locator('#usage-title').isVisible())
      await page.getByRole('button', { name: '跳跃', exact: true }).tap()
      await page.locator('[data-player][data-state=jump]').waitFor()
      await page.getByRole('button', { name: '自然运动' }).tap()
      await page.getByRole('button', { name: '小跑', exact: true }).tap()
      await page.locator('[data-player][data-state=trot]').waitFor()
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth), width)
    }
    await page.close()
  }

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  page.on('pageerror', error => errors.push(error.message))
  await page.clock.install()
  await page.goto(origin)
  const player = page.locator('[data-player]')
  const stage = page.locator('#cat')
  const character = stage.locator('#cat-character')
  const faceLeft = page.getByRole('button', { name: '朝左' })
  const click = id => page.locator(`button[data-move="${id}"]`).click()
  await stage.locator('[data-part=Head]').waitFor()
  assert.equal(await faceLeft.getAttribute('aria-pressed'), 'false')
  assert.equal(await character.getAttribute('transform'), null)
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
  await faceLeft.click()
  assert.equal(await character.getAttribute('transform'), 'matrix(-1 0 0 1 320 0)')
  assert.equal(await player.getAttribute('data-state'), 'run', 'turning keeps the current action')
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  const pausedDrawing = await character.innerHTML()
  await faceLeft.focus()
  await page.keyboard.press('Space')
  assert.equal(await faceLeft.getAttribute('aria-pressed'), 'false')
  assert.equal(await character.getAttribute('transform'), null)
  assert.equal(await character.innerHTML(), pausedDrawing, 'turning preserves the paused pose')
  const paused = await stage.innerHTML()
  await page.clock.runFor(1000)
  assert.equal(await stage.innerHTML(), paused)
  await page.getByRole('button', { name: '继续播放' }).click()
  await page.clock.runFor(255)
  assert.notEqual(await stage.innerHTML(), paused)
  await faceLeft.click()
  await page.getByRole('button', { name: '复位' }).click()
  await page.clock.runFor(1300)
  assert.equal(await player.getAttribute('data-state'), 'idle')
  assert.equal(await faceLeft.getAttribute('aria-pressed'), 'true', 'reset preserves facing')
  assert.equal(await stage.locator('[data-part=Whirl]').count(), 0)
  const tracking = page.getByRole('button', { name: '跟随鼠标' })
  const poseOffsets = () => stage.evaluate(svg => {
    const matrix = part => svg.querySelector(`[data-part="${part}"] path`).getCTM()
    return {
      gaze: matrix('EyeLeft').inverse().multiply(matrix('PupilLeft')).e,
      tilt: matrix('Body').inverse().multiply(matrix('Head')).b,
    }
  })
  const { left, right, top } = await stage.evaluate(svg => {
    const screen = svg.getScreenCTM()
    const a = new DOMPoint(25, 38).matrixTransform(screen)
    const b = new DOMPoint(295, 38).matrixTransform(screen)
    return { left: a.x, right: b.x, top: a.y }
  })
  assert.equal(await tracking.getAttribute('aria-pressed'), 'false')
  await page.mouse.move(right, top)
  await page.clock.runFor(320)
  const resting = await poseOffsets()
  assert.ok(Math.abs(resting.gaze) < 0.01 && Math.abs(resting.tilt) < 0.001, 'mouse tracking is off by default')
  await tracking.focus()
  await page.keyboard.press('Space')
  assert.equal(await tracking.getAttribute('aria-pressed'), 'true')
  await page.mouse.move(right - 1, top)
  await page.clock.runFor(320)
  const looking = await poseOffsets()
  assert.ok(looking.gaze < resting.gaze - 1 && looking.tilt < resting.tilt - 0.004, 'left-facing eyes and head follow a pointer on the screen right')
  await page.mouse.move(1, 1)
  await page.clock.runFor(1050)
  const returned = await poseOffsets()
  assert.ok(Math.abs(returned.gaze - resting.gaze) < 0.01 && Math.abs(returned.tilt - resting.tilt) < 0.001, 'leaving the canvas returns to the animation')

  await page.mouse.move(right, top)
  await page.clock.runFor(320)
  const pause = page.getByRole('button', { name: '暂停', exact: true })
  await pause.focus()
  await page.keyboard.press('Space')
  const frozen = await stage.innerHTML()
  await page.mouse.move(1, 1)
  await page.clock.runFor(450)
  assert.equal(await stage.innerHTML(), frozen, 'pausing freezes the tracked pose')
  await page.getByRole('button', { name: '继续播放' }).click()
  await page.mouse.move(right, top)
  await page.clock.runFor(320)
  assert.ok((await poseOffsets()).gaze < -1, 'resuming preserves the tracking setting')
  await faceLeft.click()
  await page.mouse.move(1, 1)
  await page.clock.runFor(1050)
  await page.mouse.move(left, top)
  await page.clock.runFor(320)
  assert.ok((await poseOffsets()).gaze < -1, 'right-facing eyes follow a pointer on the screen left')
  await tracking.click()
  assert.equal(await tracking.getAttribute('aria-pressed'), 'false')
  await page.mouse.move(left, top)
  await page.clock.runFor(1050)
  assert.ok(Math.abs((await poseOffsets()).gaze - resting.gaze) < 0.01, 'disabling settles the gaze even over the canvas')

  await page.getByRole('button', { name: '自然运动' }).click()
  await page.getByRole('button', { name: '慢走', exact: true }).click()
  for (let frame = 0; frame < 25; frame++) {
    await page.clock.runFor(40)
    const largestInset = await character.evaluate(cat => {
      const paths = [...cat.querySelectorAll('[data-part="Body"] path, [data-part="FrontLegNear"] path, [data-part="FrontLegFar"] path')]
      const toCharacter = cat.getCTM().inverse()
      const shapes = paths.map(path => ({ path, toShape: toCharacter.multiply(path.getCTM()).inverse() }))
      const edges = []
      // Sweep the rendered silhouette below the chest, including both layers of the forelegs.
      for (let y = 176; y <= 185; y++) {
        for (let x = 198; x >= 155; x -= .25) {
          if (shapes.some(({ path, toShape }) => path.isPointInFill(new DOMPoint(x, y).matrixTransform(toShape)))) {
            edges.push(x)
            break
          }
        }
      }
      if (edges.length !== 10) throw new Error('Could not sample the chest and foreleg silhouette.')
      return Math.max(...edges.slice(1).map((x, index) => edges[index] - x))
    })
    assert.ok(largestInset <= 1.25, `the slow walk chest has a ${largestInset}px step at sample ${frame}`)
  }
  await pause.click()
  const correctedDrawing = await character.innerHTML()
  await faceLeft.click()
  assert.equal(await character.getAttribute('transform'), 'matrix(-1 0 0 1 320 0)')
  assert.equal(await character.innerHTML(), correctedDrawing, 'mirroring keeps the corrected chest contour')

  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '打开工作台' }).click()
  await page.getByRole('heading', { name: '角色画布' }).waitFor()
  assert.match(new URL(page.url()).pathname, /\/studio\.html$/)
  assert.deepEqual(errors, [])
  console.log('Landing passed: all 18 actions, rapid switches, facing, pointer tracking, pause/resume/reset, reduced motion, keyboard, 5 widths, usage entry, studio entry.')
} finally {
  await browser.close()
}
