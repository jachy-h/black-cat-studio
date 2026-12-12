import { applyLayers, resolvePose } from '../packages/animation-core/sampling.ts'
import { validateAnatomy } from '../packages/animation-core/anatomy.ts'
import { catSkeleton, compileSkeleton } from '../packages/animation-core/skeleton.ts'
import { compileSkin } from '../packages/animation-core/skinning.ts'
import { validateMotion } from '../packages/animation-core/gait.ts'
import { svgDocument } from '../packages/svg-renderer/index.ts'
import type { Clip, Pose, Project, Rig, Value, Channel } from '../packages/animation-core/types'

export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const num = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const vec = (value: unknown) => Array.isArray(value) && value.length === 2 && value.every(num)
const pathValue = (value: unknown) => typeof value === 'string' && /^[\d eE.,+\-MmZzLlHhVvCcSsQqTtAa]+$/.test(value) && /^[Mm]/.test(value)
export const channels: Channel[] = ['position','rotation','scale','opacity','visibility','path','controlPoints','pivot','z']
export const eases = ['linear','in','out','inOut','step'] as const
export function validValue(channel: Channel, value: Value) {
  if (channel === 'path') return pathValue(value)
  if (channel === 'visibility') return typeof value === 'boolean'
  if (channel === 'controlPoints') return Array.isArray(value) && value.length === 4 && value.every(vec)
  if (channel === 'position' || channel === 'scale' || channel === 'pivot') return vec(value)
  return num(value)
}
const validColor = (value?: string) => !value || /^(?:#[a-f\d]{3,8}|[a-z]+)$/i.test(value)
const assert = (test: unknown, message: string) => { if (!test) throw new Error(message) }
const names = <T extends {id:string}>(items: T[]) => new Set(items.map(item => item.id))
const validId = (id: string) => typeof id === 'string' && /^[a-z][a-z\d-]*$/i.test(id) && !['constructor','prototype'].includes(id)

export function validate(project: Project) {
  assert(project.version === 1, '项目格式版本必须为 1。')
  assert(project.reference === undefined || (typeof project.reference === 'string' && /^data:image\/(png|webp|jpeg);base64,[a-z0-9+/=]+$/i.test(project.reference)), '参考图片格式无效。')
  const { rig, poses, clips, graph } = project
  assert(rig && num(rig.width) && num(rig.height) && rig.width > 0 && rig.width <= 2048 && rig.height > 0 && rig.height <= 2048 && vec(rig.anchor) && vec(rig.offset), '画布尺寸或锚点无效。')
  const parts = names(rig.parts), poseIds = names(poses), clipIds = names(clips), stateIds = names(graph.states)
  assert(parts.size > 0 && parts.size === rig.parts.length && poseIds.size === poses.length && clipIds.size === clips.length && stateIds.size === graph.states.length && clips.every(clip => !poseIds.has(clip.id)), '部件为空或资产 ID 重复。')
  for (const part of rig.parts) {
    assert(validId(part.id) && num(part.z) && vec(part.pivot) && (!part.path || pathValue(part.path)) && validColor(part.fill) && validColor(part.stroke) && (part.strokeWidth === undefined || num(part.strokeWidth)) && (!part.controlPoints || validValue('controlPoints', part.controlPoints)), `部件数据无效 ${part.id}`)
    assert(!part.clip || parts.has(part.clip), `剪裁部件不存在 ${part.clip}`)
    const visited = new Set([part.id])
    let parent = part.parent
    while (parent) {
      assert(parts.has(parent) && !visited.has(parent), `部件层级无效 ${part.id}`)
      visited.add(parent)
      parent = rig.parts.find(p => p.id === parent)?.parent
    }
  }
  if (project.character !== undefined) {
    assert(project.character?.version === 1, '角色定义版本无效。')
    validateAnatomy(project.character.anatomy, rig)
    const definition = project.character.skeleton ?? catSkeleton(rig, project.character.anatomy)
    const skeleton = definition && compileSkeleton(definition)
    if (project.character.bindings !== undefined) {
      assert(skeleton && Array.isArray(project.character.bindings), '角色绑定缺少有效骨架。')
      compileSkin(rig, skeleton!, project.character.bindings)
    }
  }
  if (project.motion !== undefined) validateMotion(project.motion)
  for (const asset of poses) {
    assert(validId(asset.id) && typeof asset.name === 'string', '姿态标识无效。')
    for (const [part, patch] of Object.entries(asset.parts)) {
      assert(parts.has(part), `姿态部件不存在 ${part}`)
      for (const [channel,value] of Object.entries(patch)) assert(channels.includes(channel as Channel) && validValue(channel as Channel,value), `姿态属性无效 ${part}.${channel}`)
    }
  }
  for (const clip of clips) {
    assert(validId(clip.id) && typeof clip.name === 'string' && typeof clip.loop === 'boolean' && num(clip.duration) && clip.duration > 0 && clip.duration <= 600000 && poseIds.has(clip.startPose) && poseIds.has(clip.endPose), `动画时长或姿态无效 ${clip.id}`)
    assert(['loop','action','transition','expression','local','effect'].includes(clip.category) && ['replace','add'].includes(clip.blend) && [1,2,3,4].includes(clip.layer) && num(clip.weight) && clip.weight >= 0 && clip.weight <= 1 && num(clip.priority) && ['immediate','safe','locked'].includes(clip.interrupt), `动画混合设置无效 ${clip.id}`)
    assert(clip.interruptAt.every((time,i) => num(time) && time >= 0 && time <= clip.duration && (!i || time > clip.interruptAt[i - 1])) && clip.events.every(event => typeof event.name === 'string' && num(event.time) && event.time >= 0 && event.time <= clip.duration), `动画事件或中断时间无效 ${clip.id}`)
    const trackIds = new Set<string>()
    for (const track of clip.tracks) {
      const id = `${track.part}.${track.channel}`
      assert(parts.has(track.part) && channels.includes(track.channel) && !trackIds.has(id) && (!track.blend || ['replace','add'].includes(track.blend)), `轨道无效 ${id}`)
      trackIds.add(id)
      assert(track.keys.every((key,i) => num(key.time) && key.time >= 0 && key.time <= clip.duration && (!i || key.time > track.keys[i - 1].time) && eases.includes(key.ease) && validValue(track.channel,key.value)), `关键帧无效 ${id}`)
    }
  }
  assert(stateIds.has(graph.initial), '初始状态不存在。')
  for (const state of graph.states) assert(validId(state.id) && typeof state.name === 'string' && poseIds.has(state.pose) && (!state.clip || clipIds.has(state.clip)) && (state.layers ?? []).every(id => clipIds.has(id)), `状态资产不存在 ${state.id}`)
  for (const edge of graph.edges) assert(stateIds.has(edge.from) && stateIds.has(edge.to) && (!edge.clip || clipIds.has(edge.clip)) && num(edge.blend) && edge.blend >= 0 && edge.blend <= 10000 && (edge.condition === undefined || typeof edge.condition === 'string'), '转换设置无效。')
  return project
}

export function importRig(text: string, current: Rig): Rig {
  const svg = new DOMParser().parseFromString(text, 'image/svg+xml')
  if (svg.documentElement.localName !== 'svg') throw new Error('无法读取 SVG。')
  const metadata = svg.getElementById('black-cat-rig')
  if (metadata?.textContent) return JSON.parse(metadata.textContent) as Rig
  const rig = clone(current)
  let imported = 0
  for (const part of rig.parts) {
    const node = svg.getElementById(part.id)
    const path = node?.localName === 'path' ? node : node?.querySelector('path')
    if (!path) continue
    const value = path.getAttribute('d')
    if (!value || !pathValue(value)) throw new Error(`路径无效 ${part.id}`)
    part.path = value
    delete part.controlPoints
    part.fill = path.getAttribute('fill') ?? part.fill
    imported++
  }
  if (!imported) throw new Error('SVG 需要包含工作台母版元数据，或使用母版坐标及部件 ID 的路径。')
  return rig
}

export function download(data: Blob | string, name: string, type = 'application/json') {
  const url = URL.createObjectURL(typeof data === 'string' ? new Blob([data], { type }) : data)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export const json = (value: unknown) => JSON.stringify(value,null,2) + '\n'
export function editableSvg(rig: Rig, pose: Pose) {
  const escaped = json(rig).replace(/&/g,'&amp;').replace(/</g,'&lt;')
  return svgDocument(rig,pose).replace('<defs>',`<metadata id="black-cat-rig">${escaped}</metadata><defs>`)
}

function canvas(width: number, height: number) {
  const element = document.createElement('canvas')
  element.width = width
  element.height = height
  const context = element.getContext('2d')
  if (!context) throw new Error('浏览器无法创建导出画布。')
  return { element, context }
}
async function drawFrame(context: CanvasRenderingContext2D, rig: Rig, pose: Pose, x: number, y: number, scale: number) {
  const img = new Image()
  const url = URL.createObjectURL(new Blob([svgDocument(rig,pose)],{type:'image/svg+xml'}))
  try {
    img.src = url
    await img.decode()
    context.drawImage(img,x,y,rig.width*scale,rig.height*scale)
  } finally {
    URL.revokeObjectURL(url)
  }
}
const png = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve,reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG 生成失败。')), 'image/png'))
export async function framePng(rig: Rig, pose: Pose, scale: number) {
  const { element, context } = canvas(rig.width*scale,rig.height*scale)
  await drawFrame(context,rig,pose,0,0,scale)
  return png(element)
}

type Entry = { name:string; bytes:Uint8Array<ArrayBuffer> }
const encoder = new TextEncoder()
function crc32(bytes: Uint8Array) {
  let crc = -1
  for (const byte of bytes) {
    crc ^= byte
    for (let bit=0;bit<8;bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return (crc ^ -1) >>> 0
}
function zip(entries: Entry[]) {
  const local: BlobPart[] = [], directory: BlobPart[] = []
  let offset = 0, length = 0
  for (const {name,bytes} of entries) {
    const filename = encoder.encode(name), crc = crc32(bytes)
    const header = new DataView(new ArrayBuffer(30)), record = new DataView(new ArrayBuffer(46))
    header.setUint32(0,0x04034b50,true); header.setUint16(4,20,true); header.setUint16(6,0x800,true)
    header.setUint32(14,crc,true); header.setUint32(18,bytes.length,true); header.setUint32(22,bytes.length,true); header.setUint16(26,filename.length,true)
    record.setUint32(0,0x02014b50,true); record.setUint16(4,20,true); record.setUint16(6,20,true); record.setUint16(8,0x800,true)
    record.setUint32(16,crc,true); record.setUint32(20,bytes.length,true); record.setUint32(24,bytes.length,true); record.setUint16(28,filename.length,true); record.setUint32(42,offset,true)
    local.push(header.buffer,filename,bytes); directory.push(record.buffer,filename)
    offset += 30+filename.length+bytes.length; length += 46+filename.length
  }
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0,0x06054b50,true); end.setUint16(8,entries.length,true); end.setUint16(10,entries.length,true)
  end.setUint32(12,length,true); end.setUint32(16,offset,true)
  return new Blob([...local,...directory,end.buffer],{type:'application/zip'})
}

export async function exportFrames(project: Project, clip: Clip, fps: number, scale: number, columns: number, sheet: boolean, progress: (done:number,total:number) => void, overlays: Clip[] = [], fixedRows = 0) {
  const count = Math.ceil(clip.duration * fps / 1000)
  if (count > 600) throw new Error('单次导出最多 600 帧。请降低采样帧率或缩短动画。')
  const w = project.rig.width*scale, h = project.rig.height*scale
  const cols = sheet ? columns : 1
  const rows = sheet && fixedRows ? fixedRows : Math.ceil(count/cols)
  if (sheet && cols*rows < count) throw new Error(`当前行列只能容纳 ${cols*rows} 帧，动画需要 ${count} 帧。`)
  if (sheet && (w*cols > 8192 || h*rows > 8192 || w*h*cols*rows > 32000000)) throw new Error('精灵图尺寸过大。请调整倍率、列数或采样帧率。')
  const {element,context} = canvas(sheet ? w*cols : w, sheet ? h*rows : h)
  const entries: Entry[] = []
  const frames = []
  const base = resolvePose(project,clip.startPose)
  for (let index=0;index<count;index++) {
    const time = index*1000/fps, duration = Math.min(1000/fps,clip.duration-time)
    const x = sheet ? index%cols*w : 0, y = sheet ? Math.floor(index/cols)*h : 0
    const name = sheet ? `${clip.id}.png` : `${clip.id}-${String(index+1).padStart(3,'0')}.png`
    context.clearRect(x,y,w,h)
    const pose = applyLayers(base,[{clip,time,wrap:false},...overlays.map(layer=>({clip:layer,time}))])
    await drawFrame(context,project.rig,pose,x,y,scale)
    if (!sheet) entries.push({name,bytes:new Uint8Array(await (await png(element)).arrayBuffer())})
    frames.push({index,name,x,y,width:w,height:h,time,duration})
    progress(index+1,count)
  }
  if (sheet) entries.push({name:`${clip.id}.png`,bytes:new Uint8Array(await (await png(element)).arrayBuffer())})
  entries.push({name:'frames.json',bytes:encoder.encode(json({id:clip.id,fps,loop:clip.loop,duration:clip.duration,anchor:project.rig.anchor.map(v=>v*scale),frames}))})
  return zip(entries)
}
