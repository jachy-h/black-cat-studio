import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'

const { chromium } = await import(process.env.BLACK_CAT_PLAYWRIGHT || 'playwright')
const browser = await chromium.launch({ channel: process.env.BLACK_CAT_BROWSER || 'chrome', headless: true })
const origin = process.env.BLACK_CAT_URL || 'http://127.0.0.1:5173'
const update = process.argv.includes('--update')
const screenshotDir = new URL('./visual/', import.meta.url)
await mkdir(screenshotDir, { recursive: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
page.setDefaultTimeout(7000)
const errors = []
page.on('pageerror', error => errors.push(error.message))
const click = (name, target = page) => target.getByRole('button', { name, exact: true }).click()
const stage = () => page.locator('.canvas-wrap .stage')
const currentTime = async () => Number(await page.getByRole('slider', { name: '播放头' }).getAttribute('aria-valuenow'))
const asset = async name => {
  const search = page.getByRole('textbox', { name: '搜索资产' })
  await search.fill(name)
  await page.locator('.asset-row').filter({has:page.getByText(name,{exact:true})}).click()
  await search.fill('')
}
const filename = (name, path = screenshotDir) => new URL(name, path)
async function baseline(name, target) {
  const actual = await target.screenshot({ animations: 'disabled' })
  const file = filename(name + '.png')
  if (update) await writeFile(file, actual)
  else {
    const expected = await readFile(file)
    if (!actual.equals(expected)) {
      const report = filename(name + '.actual.png')
      await writeFile(report, actual)
      assert.fail(`Screenshot differs: ${name}. Review ${report.pathname}`)
    }
  }
}
async function scrub(fraction) {
  const box = await page.getByRole('slider', { name: '播放头' }).boundingBox()
  await page.mouse.click(box.x + box.width * fraction, box.y + box.height / 2)
}
const matrixValues = (value) => value.match(/-?\d+(?:\.\d+)?/g).map(Number)
const partTransform = part => stage().locator(`[data-part="${part}"] > path`).getAttribute('transform')
const handle = id => stage().locator(`[data-transform-handle="${id}"] .gizmo-chip`)
async function center(locator) {
  const box=await locator.boundingBox()
  return [box.x+box.width/2,box.y+box.height/2]
}
async function dragHandle(id, dx, dy, during) {
  const [x,y]=await center(handle(id))
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x+dx,y+dy,{steps:8})
  if(during) await during()
  await page.mouse.up()
}
async function tailRootIsInsideBody() {
  return stage().evaluate(scene=>{
   const tail=scene.querySelector('[data-part="Tail"] > path')
   const body=scene.querySelector('[data-part="Body"] > path')
   const points=tail.getAttribute('d').match(/-?\d+(?:\.\d+)?/g).map(Number)
   const center=new DOMPoint((points[0]+points.at(-2))/2,(points[1]+points.at(-1))/2)
   const matrix=body.getCTM().inverse().multiply(tail.getCTM())
   const inside=new DOMPoint(matrix.a*center.x+matrix.c*center.y+matrix.e,matrix.b*center.x+matrix.d*center.y+matrix.f)
   return body.isPointInFill(inside) && body.isPointInFill(new DOMPoint(inside.x-2,inside.y))
  })
}
async function exportFile(kind, setup = async () => {}) {
  await click('导出')
  await page.getByLabel('文件格式').selectOption(kind)
  await setup()
  const pending = page.waitForEvent('download')
  await click('导出文件')
  const downloaded = await pending
  return readFile(await downloaded.path())
}
function zipFiles(data) {
  const files = {}
  let at = 0
  while (data.readUInt32LE(at) === 0x04034b50) {
    const length = data.readUInt32LE(at + 18)
    const namesize = data.readUInt16LE(at + 26)
    const offset = at + 30
    const start = offset + namesize + data.readUInt16LE(at + 28)
    files[data.toString('utf8', offset, offset + namesize)] = data.subarray(start, start + length)
    at = start + length
  }
  assert.equal(data.readUInt32LE(at), 0x02014b50)
  return files
}
function bounds(data) {
  return page.evaluate(async path => {
    const img = new Image()
    img.src = path
    await img.decode()
    const canvas = Object.assign(document.createElement('canvas'), {width:img.width,height:img.height})
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img,0,0)
    const pixels = ctx.getImageData(0,0,img.width,img.height).data
    let left = img.width, top = img.height, right = 0, bottom = 0
    for(let y=0;y<img.height;y++) for(let x=0;x<img.width;x++) if(pixels[(y*img.width+x)*4+3]>0) {
      left=Math.min(left,x); top=Math.min(top,y); right=Math.max(right,x); bottom=Math.max(bottom,y)
    }
    return {left,top,right,bottom,width:img.width,height:img.height}
  }, 'data:image/png;base64,' + data.toString('base64'))
}
function padded(box) {
  assert.ok(box.left>4 && box.top>4 && box.right<box.width-5 && box.bottom<box.height-5, JSON.stringify(box))
  assert.ok(box.right>box.left && box.bottom>box.top)
}
try {
  await page.goto(new URL('./studio.html', `${origin.replace(/\/$/, '')}/`).href, {waitUntil:'networkidle'})
  await page.getByRole('heading', { name: '角色画布' }).waitFor()
  // Capture the art without editing controls or live playback.
  const baselineStage = async name => {
    await click('预览')
    await baseline(name, stage())
    await click('编辑')
  }
  await baselineStage('stand')
  await asset('SitIdle')
  await baselineStage('sit')
  await asset('SitDown')
  await scrub(.5)
  await baselineStage('sit-down-mid')
  await asset('Blink')
  await scrub(1050/2400)
  await baselineStage('blink-closed')
  await asset('RunLoop')
  await baselineStage('run-01')
  await scrub(.5)
  await baselineStage('run-05')
  await scrub(160/640)
  await baselineStage('run-airborne')
  await asset('慢慢推 · 循环')
  await scrub(310/800)
  await baselineStage('push-contact')
  await asset('推东西 · 循环')
  await baselineStage('spin-push-01')
  await scrub(.5)
  await baselineStage('spin-push-05')
  await asset('Jump')
  await scrub(470/1050)
  await baselineStage('jump-airborne')
  await asset('SleepLoop')
  await baselineStage('sleep')
  await asset('LieIdle')
  await baselineStage('lie')
  await asset('双脚站立')
  await baselineStage('upright')


  for (const [id,frame,name] of [['Stretch',480/1570,'stretch-peak'],['SitDown',140/760,'sit-down-anticipation'],['StandUp',540/660,'stand-up-recovery']]) {
    await asset(id)
    await scrub(frame)
    await baselineStage(name)
    for (let i=0;i<=24;i++) {
      const fraction=i===24?.999:i/24
      await scrub(fraction)
      assert.ok(await tailRootIsInsideBody(),`${id} ${Math.round(fraction*100)}% tail root should overlap the body`)
    }
  }

  await asset('Idle')
  await scrub(.38)
  const initialBody=await partTransform('Body')
  const positionX=page.getByRole('spinbutton',{name:'位置 X'})
  const scaleX=page.getByRole('spinbutton',{name:'缩放 X'})
  const scaleY=page.getByRole('spinbutton',{name:'缩放 Y'})
  await click('移动部件')
  await dragHandle('position',24,14,async()=>{
    assert.ok(Number(await positionX.inputValue())>10,'inspector updates during drag')
    assert.notEqual(await partTransform('Body'),initialBody,'canvas updates during drag')
  })
  assert.ok(await stage().locator('[data-part="Body"]').count())
  await click('撤销')
  assert.equal(await partTransform('Body'),initialBody)

  await click('缩放部件')
  const beforeScaleX=Number(await scaleX.inputValue()), beforeScaleY=Number(await scaleY.inputValue())
  await dragHandle('scale-x',18,0)
  assert.ok(Number(await scaleX.inputValue())>beforeScaleX+.2)
  assert.equal(Number(await scaleY.inputValue()),beforeScaleY)
  await click('撤销')
  await dragHandle('scale',18,18)
  assert.ok(Number(await scaleX.inputValue())>beforeScaleX+.2)
  assert.ok(Number(await scaleY.inputValue())>beforeScaleY+.2)
  await click('撤销')

  await click('旋转部件')
  await dragHandle('rotation',30,30)
  assert.ok(Number(await page.getByLabel('旋转',{exact:true}).inputValue())>45)
  const rotated = matrixValues(await partTransform('Body'))
  await click('移动旋转中心')
  const pivotX=page.getByRole('spinbutton',{name:'旋转中心 X'})
  const beforePivot=Number(await pivotX.inputValue())
  await dragHandle('pivot',16,18)
  assert.notEqual(Number(await pivotX.inputValue()),beforePivot)
  const shiftedPivot = matrixValues(await partTransform('Body'))
  for(let i=0;i<6;i++) assert.ok(Math.abs(rotated[i]-shiftedPivot[i])<.01,'pivot drag preserves the visible pose')
  await click('撤销')
  assert.equal(Number(await pivotX.inputValue()),beforePivot)
  await click('撤销')
  assert.equal(await partTransform('Body'),initialBody)
  await click('选择部件')
  await click('角色对照')
  await page.getByRole('checkbox', {name:'叠加参考图'}).check()
  assert.equal(await page.locator('.compare-grid section').nth(1).locator('image').count(), 1)
  await page.getByRole('slider', {name:'叠加透明度', exact:false}).fill('0.65')
  assert.equal(await page.locator('.compare-grid section').nth(1).locator('image').getAttribute('opacity'), '0.65')
  const anatomy = page.getByRole('checkbox', {name:'显示身体区域'})
  await anatomy.check()
  assert.equal(await page.locator('.compare-grid .part-selected').getAttribute('data-part'), 'Body')
  const regionPicker = page.getByRole('combobox', {name:'身体区域'})
  await regionPicker.selectOption('FrontLegNearPaw')
  assert.equal(await page.locator('.anatomy-marker circle').getAttribute('cx'), '103')
  await regionPicker.selectOption('EyelidRight')
  assert.equal(await page.locator('.compare-grid .part-selected').getAttribute('data-part'), 'EyeRight')
  await anatomy.uncheck()
  assert.equal(await page.locator('.anatomy-marker').count(), 0)
  await click('骨骼与姿态')
  const footTarget = page.locator('[data-foot-target=FrontLegNear]')
  const targetBox = await footTarget.boundingBox()
  const beforeFoot = await footTarget.getAttribute('cy')
  await page.mouse.move(targetBox.x+targetBox.width/2,targetBox.y+targetBox.height/2)
  await page.mouse.down()
  await page.mouse.move(targetBox.x+targetBox.width/2+10,targetBox.y+targetBox.height/2-25,{steps:5})
  await page.mouse.up()
  assert.ok(Number(await footTarget.getAttribute('cy')) < Number(beforeFoot))
  await click('恢复标准姿态')
  assert.equal(await footTarget.getAttribute('cy'), beforeFoot)
  await page.getByLabel('求解方式').selectOption('fk')
  await page.getByRole('combobox', {name:'骨骼',exact:true}).selectOption('Chest')
  await page.getByRole('slider', {name:'局部角度',exact:false}).fill('12')
  await page.getByRole('textbox',{name:'姿态名称'}).fill('绑骨测试姿态')
  await click('保存为姿态资产')
  await page.getByText('骨骼结构与关节限制',{exact:true}).click()
  await page.getByRole('textbox',{name:'新骨骼 ID'}).fill('ChestExtra')
  await click('添加子骨骼')
  const bonePicker = page.getByRole('combobox', {name:'骨骼',exact:true})
  await bonePicker.selectOption('ChestExtra')
  assert.equal(await page.getByLabel('父骨骼').inputValue(), 'Chest')
  await click('删除选中骨骼')
  assert.equal(await bonePicker.locator('option[value=ChestExtra]').count(), 0)
  await click('动画工作台')
  await asset('Idle')
  await scrub(.25)
  const beforeDrag = await currentTime()
  assert.ok(Math.abs(beforeDrag - 600) < 4)
  await click('添加关键帧')
  const key = page.locator('.key-target.selected')
  const box = await key.boundingBox()
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2)
  await page.mouse.down()
  await page.mouse.move(box.x+box.width/2+46,box.y+box.height/2,{ steps:5 })
  await page.mouse.up()
  assert.ok(await currentTime()>beforeDrag)
  await page.getByRole('spinbutton', { name:'缩放 X' }).fill('1.2')
  await page.getByRole('spinbutton', { name:'缩放 X' }).blur()
  await page.getByLabel('插值', {exact:true}).selectOption('out')
  await click('复制关键帧')
  await click('删除关键帧')
  await click('撤销')
  await click('重做')
  await click('保存项目')
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('black-cat-studio-project-v1')))
  assert.ok(saved.poses.find(pose => pose.name === '绑骨测试姿态')?.parts.Head.position.some(Boolean))
  const scale = saved.clips.find(c=>c.id==='idle').tracks.find(t=>t.part==='Body'&&t.channel==='scale')
  assert.ok(scale.keys.some(k=>k.value[0]===1.2 && k.ease==='out'))

  await asset('RunLoop')
  const png = await exportFile('png',()=>page.getByLabel('尺寸倍率').fill('1'))
  assert.equal(png.readUInt32BE(16),320)
  assert.equal(png.readUInt32BE(20),260)
  padded(await bounds(png))
  const sequence = zipFiles(await exportFile('sequence',async()=>{
    await page.getByLabel('采样 FPS').fill('12')
    await page.getByLabel('尺寸倍率').fill('1')
  }))
  const sequenceMeta = JSON.parse(sequence['frames.json'])
  assert.equal(sequenceMeta.frames.length, 8)
  assert.deepEqual(sequenceMeta.anchor,[160,207])
  assert.equal(sequenceMeta.loop,true)
  assert.ok(Math.abs(sequenceMeta.frames.reduce((sum,frame)=>sum+frame.duration,0)-640)<.001)
  for(const frame of sequenceMeta.frames) padded(await bounds(sequence[frame.name]))
  const sheet = zipFiles(await exportFile('sheet',async()=>{
    await page.getByLabel('精灵图列数').fill('4')
    await page.getByLabel('行数（0 自动）').fill('3')
  }))
  const sheetMeta = JSON.parse(sheet['frames.json'])
  assert.equal(sheetMeta.frames[4].x,0)
  assert.equal(sheetMeta.frames[4].y,260)
  assert.equal(sheet['run-loop.png'].readUInt32BE(16),1280)
  assert.equal(sheet['run-loop.png'].readUInt32BE(20),780)
  await asset('Jump')
  const jump = zipFiles(await exportFile('sequence'))
  for (const frame of JSON.parse(jump['frames.json']).frames) padded(await bounds(jump[frame.name]))
  const full = JSON.parse(await exportFile('project'))
  assert.equal(full.version,1)
  const rig = await exportFile('rig')
  assert.match(rig.toString(), /<metadata id="black-cat-rig">/)
  await page.locator('input[type=file]').setInputFiles({name:'black-cat-rig.svg',mimeType:'image/svg+xml',buffer:rig})
  await page.getByRole('status').filter({hasText:'资产已导入'}).waitFor()
  await page.locator('input[type=file]').setInputFiles({name:'project.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(full))})
  await page.getByRole('status').filter({hasText:'资产已导入'}).waitFor()
  await page.locator('input[type=file]').setInputFiles({name:'reference.png',mimeType:'image/png',buffer:png})
  await page.getByRole('status').filter({hasText:'参考图已添加'}).waitFor()
  const restored = JSON.parse(await exportFile('project'))
  assert.match(restored.reference,/^data:image\/png;base64,/)

  await click('状态机')
  await page.getByLabel('起始状态').selectOption('sleep')
  await page.getByLabel('目标状态').selectOption('run')
  await click('测试转换')
  await page.locator('.graph-preview').getByText('Sleep → Lie → Idle → Run').waitFor()
  await click('行为实验场')
  const facing = page.getByRole('combobox', { name: '朝向' })
  assert.equal(await facing.inputValue(), 'right')
  const lab = page.locator('.lab-stage svg')
  const character = lab.locator('g:has(> [data-part="Head"])')
  await facing.focus()
  assert.ok(await facing.evaluate(select => select.matches(':focus-visible')))
  await facing.selectOption('left')
  assert.equal(await character.getAttribute('transform'), 'matrix(-1 0 0 1 320 0)')
  const tracking = page.getByRole('checkbox', { name: '跟随鼠标' })
  assert.equal(await tracking.isChecked(), false)
  await tracking.check()
  const headStrength = page.getByRole('slider', { name: '头部强度' })
  assert.equal(await headStrength.inputValue(), '0.5')
  await headStrength.press('Home')
  assert.equal(await headStrength.inputValue(), '0')
  const pupil = () => page.locator('.lab-stage [data-part="PupilLeft"] > path').getAttribute('transform')
  const [right, top] = await lab.evaluate(svg => {
    const { x, y } = new DOMPoint(294, 36).matrixTransform(svg.getScreenCTM())
    return [x, y]
  })
  const restingX = matrixValues(await pupil())[4]
  await page.mouse.move(right, top)
  await page.waitForFunction(x => {
    const value = document.querySelector('.lab-stage [data-part="PupilLeft"] > path')?.getAttribute('transform')
    return value && Number(value.match(/-?\d+(?:\.\d+)?/g)[4]) < x - 1
  }, restingX)
  await tracking.uncheck()
  const actions=page.locator('.behavior-buttons').first()
  await click('Jump',actions)
  await page.waitForTimeout(185)
  await click('Run',actions)
  await page.locator('.graph-readout').getByText('Jump → Idle → Run',{exact:false}).waitFor()
  assert.equal(await character.getAttribute('transform'), 'matrix(-1 0 0 1 320 0)')
  await facing.selectOption('right')
  assert.equal(await character.getAttribute('transform'), null)
  assert.equal(await page.locator('.graph-readout strong').first().textContent(), 'Run')
  await page.setViewportSize({width:420,height:860})
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),420)
  await click('自然运动')
  await click('小跑')
  await page.getByLabel('当前运动状态').getByText('小跑',{exact:true}).waitFor()
  await page.getByRole('checkbox',{name:'显示运动调试'}).check()
  assert.equal(await page.locator('.motion-range').count(), 4)
  await click('停下')
  await page.getByLabel('当前运动状态').getByText('站立',{exact:true}).waitFor()
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),420)
  await click('动画工作台')
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),420)
  const legacy=structuredClone(full)
  const walk=legacy.clips.find(clip=>clip.id==='walk-loop')
  for (const row of walk.tracks) {
    const keys=row.keys
    row.keys=keys.map((key,index)=>({...key,time:walk.duration-key.time,ease:keys[index-1]?.ease??key.ease})).reverse()
  }
  const tail=(project,id)=>project.clips.find(clip=>clip.id===id).tracks.find(track=>track.part==='Tail'&&track.channel==='controlPoints')
  const stretch=tail(legacy,'stretch')
  stretch.keys[1].value[0][0]=stretch.keys[2].value[0][0]=35
  const authored=tail(legacy,'sit-down')
  authored.keys[1].value[0][0]=38
  authored.keys[2].value[0][0]=44
  authored.keys[1].value[3][1]=66
  await page.evaluate(project=>localStorage.setItem('black-cat-studio-project-v1',JSON.stringify(project)),legacy)
  await page.reload({waitUntil:'networkidle'})
  const upgraded=JSON.parse(await exportFile('project'))
  assert.deepEqual(upgraded.clips.find(clip=>clip.id==='walk-loop').tracks,full.clips.find(clip=>clip.id==='walk-loop').tracks)
  assert.deepEqual(tail(upgraded,'stretch').keys,tail(full,'stretch').keys)
  assert.deepEqual(tail(upgraded,'sit-down').keys,authored.keys)

  const legacyHug=structuredClone(full)
  legacyHug.clips=legacyHug.clips.filter(clip=>!['hug-star','hug-star-in','hug-star-out'].includes(clip.id))
  legacyHug.graph.states=legacyHug.graph.states.filter(state=>state.id!=='hug-star')
  legacyHug.graph.edges=legacyHug.graph.edges.filter(edge=>edge.from!=='hug-star'&&edge.to!=='hug-star')
  await page.evaluate(project=>localStorage.setItem('black-cat-studio-project-v1',JSON.stringify(project)),legacyHug)
  await page.reload({waitUntil:'networkidle'})
  const migrated=JSON.parse(await exportFile('project'))
  for(const id of ['hug-star','hug-star-in','hug-star-out']) assert.ok(migrated.clips.some(clip=>clip.id===id),id)
  assert.ok(migrated.graph.states.some(state=>state.id==='hug-star'))
  assert.ok(migrated.graph.edges.some(edge=>edge.from==='sit'&&edge.to==='hug-star'))

  assert.deepEqual(errors,[])
  process.stdout.write('Browser checks passed: transform handles, tail seams, saved-project upgrades, editing, reference overlay, transition routing, facing, pointer tracking and transparent exports.\n')
} finally {
  await browser.close()
}
