import type { Patch, Point, Pose, Rig } from '../animation-core/types.ts'

type Matrix = [number, number, number, number, number, number]
const identity: Matrix = [1, 0, 0, 1, 0, 0]
const n = (value: number) => Number(value.toFixed(4))
const escape = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)
const multiply = ([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix =>
  [a*g+c*h, b*g+d*h, a*i+c*j, b*i+d*j, a*k+c*l+e, b*k+d*l+f]
const translate = ([x, y]: Point): Matrix => [1, 0, 0, 1, x, y]
export const transformPoint = ([a,b,c,d,e,f]: readonly [...Matrix], [x,y]: Point): Point => [a*x+c*y+e,b*x+d*y+f]
export const matrixString = (m: readonly [...Matrix]) => `matrix(${m.map(n).join(' ')})`

function localTransform(patch: Patch) {
  const [x, y] = patch.pivot as Point
  const position = patch.position as Point
  const [sx, sy] = patch.scale as Point
  const angle = (patch.rotation as number) * Math.PI / 180
  const cos = Math.cos(angle), sin = Math.sin(angle)
  return multiply(multiply(translate([x + position[0], y + position[1]]), [cos*sx, sin*sx, -sin*sy, cos*sy, 0, 0]), translate([-x,-y]))
}

export function tailPath(points: Point[]) {
  if (points.length !== 4) return ''
  const widths = [7, 8.7, 10, 11.4]
  const banks = [-1, 1].map(side => points.map(([x, y], i): Point => {
    const end = points[Math.min(i + 1, 3)], start = points[Math.max(i - 1, 0)]
    const dx = end[0] - start[0], dy = end[1] - start[1]
    const length = Math.hypot(dx, dy) || 1
    return [x - side * widths[i] * dy / length, y + side * widths[i] * dx / length]
  }))
  const str = (p: Point) => p.map(n).join(' ')
  const [left, right] = banks
  const tip = points[3], handle = points[2]
  const dx = tip[0] - handle[0], dy = tip[1] - handle[1], length = Math.hypot(dx, dy) || 1
  const round = (p: Point): Point => [p[0]+dx/length*15.3,p[1]+dy/length*15.3]
  return `M ${str(left[0])} C ${str(left[1])} ${str(left[2])} ${str(left[3])} C ${str(round(left[3]))} ${str(round(right[3]))} ${str(right[3])} C ${str(right[2])} ${str(right[1])} ${str(right[0])} Z`
}

export function geometry(rig: Rig, pose: Pose) {
  const offset = translate(rig.offset)
  const entries = new Map<string, { matrix: Matrix; alpha: number; visible: boolean }>()
  const byId = new Map(rig.parts.map(part => [part.id, part]))
  function world(id: string): { matrix: Matrix; alpha: number; visible: boolean } {
    const existing = entries.get(id)
    if (existing) return existing
    const part = byId.get(id)!
    const p = pose[id]
    const parent = part.parent ? world(part.parent) : { matrix: offset, alpha: 1, visible: true }
    const entry = { matrix: multiply(parent.matrix, localTransform(p)), alpha: parent.alpha * Number(p.opacity), visible: parent.visible && Boolean(p.visibility) }
    entries.set(id, entry)
    return entry
  }
  return rig.parts.map(part => {
    const patch = pose[part.id]
    const entry = world(part.id)
    const controlPoints = patch.controlPoints as Point[] | undefined
    const path = controlPoints ? tailPath(controlPoints) : patch.path as string | undefined
    return { ...part, ...entry, path, z: Number(patch.z), pivot: transformPoint(entry.matrix, patch.pivot as Point), controls: controlPoints?.map(control => transformPoint(entry.matrix, control)) }
  })
}

function clipPrefix(parts: ReturnType<typeof geometry>) {
  const targets = new Set(parts.flatMap(part => part.clip ? [part.clip] : []))
  const fingerprint = parts.filter(part => targets.has(part.id))
    .map(part => `${part.id}:${part.path}:${matrixString(part.matrix)}`).join('|')
  let hash = 2166136261
  for (const char of fingerprint) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
  return `cat-${(hash >>> 0).toString(36)}`
}

export function drawSvg(rig: Rig, pose: Pose, prefix?: string, selected = '') {
  return drawSvgParts(geometry(rig, pose), prefix, selected)
}

export function drawSvgParts(parts: ReturnType<typeof geometry>, prefix?: string, selected = '') {
  const scope = prefix ?? clipPrefix(parts)
  const definitions: string[] = []
  const paths: string[] = []
  for (const part of [...parts].sort((a,b) => a.z-b.z)) {
    if (!part.visible || !part.path || part.alpha <= 0) continue
    const clip = part.clip ? parts.find(item => item.id === part.clip) : undefined
    const clipId = `${scope}-${part.id}`
    if (clip?.path) definitions.push(`<clipPath id="${escape(clipId)}" clipPathUnits="userSpaceOnUse"><path d="${escape(clip.path)}" transform="${matrixString(clip.matrix)}"/></clipPath>`)
    const highlight = part.id === selected ? ' class="part-selected"' : ''
    paths.push(`<g id="${escape(scope)}-part-${escape(part.id)}" data-part="${escape(part.id)}"${highlight}${clip?.path ? ` clip-path="url(#${escape(clipId)})"` : ''}><path d="${escape(part.path)}" transform="${matrixString(part.matrix ?? identity)}" fill="${escape(part.fill ?? '#151513')}" stroke="${escape(part.stroke ?? 'none')}" stroke-width="${part.strokeWidth ?? 0}" stroke-linejoin="round" opacity="${n(part.alpha)}"/></g>`)
  }
  return `<defs>${definitions.join('')}</defs>${paths.join('')}`
}

export function svgDocument(rig: Rig, pose: Pose, prefix?: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${rig.width} ${rig.height}" width="${rig.width}" height="${rig.height}">${drawSvg(rig, pose, prefix)}</svg>`
}
