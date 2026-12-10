import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { Behavior } from '../packages/animation-core/state-machine.ts'
import { resolvePose, sampleClip } from '../packages/animation-core/sampling.ts'
import { svgDocument } from '../packages/svg-renderer/index.ts'

const assets = new URL('../public/assets/', import.meta.url)
const read = async file => JSON.parse(await readFile(new URL(file, assets), 'utf8'))
const group = async name => {
  const files = await readdir(new URL(name, assets))
  return Promise.all(files.filter(file => file.endsWith('.json')).sort().map(file => read(`${name}/${file}`)))
}
const [rig, graph, poses, animations, expressions, effects] = await Promise.all([
  read('character/rig.json'), read('state-machine/default.json'), ...['poses', 'animations', 'expressions', 'effects'].map(group),
])
const project = { version: 1, rig, graph, poses, clips: [...animations, ...expressions, ...effects] }
const clips = new Map(project.clips.map(clip => [clip.id, clip]))
const output = resolve(process.env.BLACK_CAT_REVIEW_DIR || 'artifacts/motion-review')
const { chromium } = await import(process.env.BLACK_CAT_PLAYWRIGHT || 'playwright')
const browser = await chromium.launch({ channel: process.env.BLACK_CAT_BROWSER || 'chrome' })

function frameTimes(duration, marks = []) {
  const points = [...new Set([0, duration, ...marks.filter(time => time >= 0 && time <= duration)])].sort((a, b) => a - b)
  const times = []
  for (let index = 1; index < points.length; index++) {
    const start = points[index - 1]
    const end = points[index]
    const steps = Math.max(2, Math.ceil((end - start) / 80))
    for (let step = 0; step < steps; step++) times.push(Math.round(start + (end - start) * step / steps))
  }
  times.push(duration)
  return [...new Set(times)]
}

const clipMarks = clip => [
  ...clip.interruptAt, ...clip.events.map(event => event.time), ...clip.tracks.flatMap(track => track.keys.map(key => key.time)),
  ...(clip.loop ? [clip.duration - 1] : []),
]

const rows = []
function add(kind, id, times, sample, ground = true) {
  rows.push({ kind, id, ground, frames: times.map(time => ({ time, svg: svgDocument(rig, sample(time)) })) })
}

function trace(kind, id, duration, marks, behavior, cues = [], ground = true) {
  let elapsed = 0
  const queue = [...cues]
  add(kind, id, frameTimes(duration, [...marks, ...cues.map(([time]) => time)]), time => {
    while (queue[0]?.[0] <= time) {
      const [at, target, oneShot] = queue.shift()
      behavior.advance(at - elapsed)
      const accepted = oneShot ? behavior.playAction(target) : behavior.trigger(target)
      if (!accepted) throw new Error(`Could not play ${target} in ${id}: ${behavior.error}`)
      elapsed = at
    }
    behavior.advance(time - elapsed)
    elapsed = time
    return behavior.sample()
  }, ground)
}

for (const [kind, items] of [['animation', animations], ['expression', expressions], ['effect', effects]]) {
  for (const clip of items) {
    add(kind, clip.id, frameTimes(clip.duration, clipMarks(clip)), time => sampleClip(project, clip, time, false), clip.startPose !== 'airborne')
  }
}
for (const pose of poses) add('pose', pose.id, [0], () => resolvePose(project, pose.id), pose.id !== 'airborne')
for (const state of graph.states) {
  const clip = clips.get(state.clip)
  const marks = [clip, ...(state.layers ?? []).map(id => clips.get(id))].filter(Boolean)
  const duration = Math.max(1, ...marks.map(layer => layer.duration))
  trace('state', state.id, duration, marks.flatMap(clipMarks), new Behavior(project, state.id))
}
for (const edge of graph.edges) {
  const clip = clips.get(edge.clip)
  const duration = clip?.duration ?? edge.blend
  const actor = new Behavior(project, edge.from)
  const start = edge.condition === 'clip-ended' ? clips.get(actor.current.clip).duration : 0
  const marks = [...(clip ? clipMarks(clip) : []), edge.blend, duration - edge.blend].map(time => time + start)
  const cues = edge.condition === 'clip-ended' ? [] : [[0, edge.to]]
  trace('transition', `${edge.from}-to-${edge.to}`, start + duration + 80, marks, actor, cues)
}
for (const scenario of [
  { id: 'turn-before-sitting', start: 'idle', duration: 2500, cues: [[0, 'sit'], [225, 'run'], [780, 'walk'], [1250, 'idle']] },
  { id: 'sleep-to-run-to-jump', start: 'sleep', duration: 3600, cues: [[0, 'run'], [400, 'jump'], [550, 'run'], [2250, 'jump'], [2800, 'sit']] },
  { id: 'jump-to-sit', start: 'jump', duration: 2050, cues: [[370, 'sit']] },
  { id: 'run-to-crouch-to-walk', start: 'run', duration: 2300, cues: [[85, 'crouch'], [580, 'walk'], [990, 'crouch'], [1480, 'walk']] },
  { id: 'upright-to-lie-to-sleep', start: 'upright', duration: 3400, cues: [[0, 'lie'], [220, 'upright'], [410, 'sleep']] },
  { id: 'stretch-replay-and-reset', start: 'idle', duration: 1750, cues: [[455, 'stretch', true], [970, 'stretch', true], [1450, 'idle']] },
  { id: 'wave-to-run', start: 'sit', duration: 2050, cues: [[315, 'wave', true], [875, 'run']] },
  { id: 'push-to-run-to-jump', start: 'push', duration: 3150, cues: [[170, 'run'], [1700, 'jump']] },
  { id: 'run-to-push-to-walk', start: 'run', duration: 3200, cues: [[200, 'push'], [1960, 'walk']] },
  { id: 'push-retrigger', start: 'idle', duration: 2700, cues: [[0, 'push'], [260, 'run'], [415, 'push'], [1600, 'idle']] },
]) {
  trace('interrupt', scenario.id, scenario.duration, [], new Behavior(project, scenario.start), scenario.cues)
}

try {
  const page = await browser.newPage()
  await mkdir(output, { recursive: true })
  const columns = 6
  const framesPerSheet = 24
  const manifest = []
  for (const { kind, id, frames, ground } of rows) {
    const sheets = []
    for (let start = 0; start < frames.length; start += framesPerSheet) {
      const batch = frames.slice(start, start + framesPerSheet)
      const png = await page.evaluate(async ({ batch, columns, ground, anchor, width, height }) => {
        const canvas = document.createElement('canvas')
        canvas.width = Math.min(columns, batch.length) * width
        const cellHeight = height + 24
        canvas.height = Math.ceil(batch.length / columns) * cellHeight
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#f2efe7'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        const frameCanvas = Object.assign(document.createElement('canvas'), { width, height })
        const frameContext = frameCanvas.getContext('2d', { willReadFrequently: true })
        const images = await Promise.all(batch.map(async ({ svg }) => {
          const img = new Image()
          img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
          await img.decode()
          return img
        }))
        for (const [index, frame] of batch.entries()) {
          const x = index % columns * width
          const y = Math.floor(index / columns) * cellHeight
          ctx.strokeStyle = '#dedbd0'
          ctx.strokeRect(x + .5, y + .5, width, cellHeight)
          if (ground) {
            ctx.strokeStyle = '#9a9587'
            ctx.beginPath()
            ctx.moveTo(x + 36, y + anchor[1] + .5)
            ctx.lineTo(x + width - 36, y + anchor[1] + .5)
            ctx.stroke()
          }
          frameContext.clearRect(0, 0, width, height)
          frameContext.drawImage(images[index], 0, 0)
          const pixels = frameContext.getImageData(0, 0, width, height).data
          let hasArtwork = false
          for (let offset = 3; offset < pixels.length; offset += 4) {
            if (!pixels[offset]) continue
            hasArtwork = true
            const pixel = (offset - 3) / 4
            const column = pixel % width
            const row = Math.floor(pixel / width)
            if (column < 5 || column >= width - 5 || row < 5 || row >= height - 5) {
              throw new Error(`Artwork reaches the canvas edge at ${frame.time} ms`)
            }
          }
          if (!hasArtwork) throw new Error(`Empty frame at ${frame.time} ms`)
          ctx.drawImage(frameCanvas, x, y)
          ctx.fillStyle = '#272721'
          ctx.font = '15px monospace'
          ctx.textAlign = 'center'
          ctx.fillText(`${frame.time} ms`, x + width / 2, y + height + 17)
        }
        return canvas.toDataURL('image/png').split(',')[1]
      }, { batch, columns, ground, anchor: rig.anchor, width: rig.width, height: rig.height })
      const file = `${kind}-${id}-${sheets.length + 1}.png`
      await writeFile(join(output, file), Buffer.from(png, 'base64'))
      sheets.push({ file, times: batch.map(frame => frame.time) })
    }
    manifest.push({ kind, id, sheets })
  }
  await writeFile(join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  const groups = Map.groupBy(manifest, row => row.kind)
  const sections = [...groups].map(([kind, entries]) => `<section><h2>${kind}</h2><ul>${entries.map(({ id, sheets }) =>
    `<li>${id} <span>${sheets.map(({ file, times }) => `<a href="${file}">${times[0]}–${times.at(-1)} ms</a>`).join(' ')}</span></li>`,
  ).join('')}</ul></section>`)
  await writeFile(join(output, 'index.html'), `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>小黑猫动作验收图</title>
<style>body{font:16px/1.6 system-ui;max-width:68rem;margin:3rem auto;padding:0 1rem;background:#f2efe7;color:#272721}li{padding:.4em 0;border-bottom:1px solid #d8d2c3}a{display:inline-block;margin:0 .35em;color:#2f5b46}span{margin-left:.75em}</style>
<h1>小黑猫动作验收图</h1><p>按资产和状态转换索引 PNG 帧图。帧下方标注采样时间，横线表示母版地面。</p>${sections.join('')}`)
  console.log(`${rows.length} sequences, ${rows.reduce((sum, row) => sum + row.frames.length, 0)} frames → ${output}`)
} finally {
  await browser.close()
}
