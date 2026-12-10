import type { Blend, Clip, Ease, Patch, Pose, Project, Rig, Track, Value } from './types.ts'

const defaults: Patch = { position: [0, 0], rotation: 0, scale: [1, 1], opacity: 1, visibility: true }
const numeric = /[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi
export const clamp = (value: number, min = 0, max = 1) => Math.max(min, Math.min(max, value))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
export function ease(t: number, curve: Ease) {
  switch (curve) {
    case 'in': return t * t
    case 'out': return 1 - (1 - t) ** 2
    case 'inOut': return t * t * (3 - 2 * t)
    case 'step': return t < 1 ? 0 : 1
    default: return t
  }
}

export function interpolate(a: Value, b: Value, t: number): Value {
  if (t <= 0 || a === b) return a
  if (t >= 1) return b
  if (typeof a === 'number' && typeof b === 'number') return mix(a, b, t)
  if (typeof a === 'string' && typeof b === 'string') {
    const from = a.match(numeric)
    const to = b.match(numeric)
    if (!from || from.length !== to?.length || a.replace(numeric, '#').replace(/[ ,]+/g, '') !== b.replace(numeric, '#').replace(/[ ,]+/g, '')) return a
    let index = 0
    return a.replace(numeric, () => String(Number(mix(Number(from[index]), Number(to[index++]), t).toFixed(4))))
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    if (typeof a[0] === 'number' && typeof b[0] === 'number') return [mix(a[0], b[0], t), mix(a[1] as number, b[1] as number, t)]
    if (Array.isArray(a[0]) && Array.isArray(b[0])) return a.map((point, i) => interpolate(point, b[i], t)) as Value
  }
  return a
}

export function rigPose(rig: Rig): Pose {
  return Object.fromEntries(rig.parts.map(part => [part.id, {
    ...defaults,
    pivot: part.pivot,
    z: part.z,
    visibility: part.visibility ?? true,
    ...(part.path ? { path: part.path } : {}),
    ...(part.controlPoints ? { controlPoints: part.controlPoints } : {}),
  }]))
}

export function resolvePose(project: Project, id: string): Pose {
  const pose = rigPose(project.rig)
  const overrides = project.poses.find(asset => asset.id === id)?.parts ?? {}
  for (const [part, patch] of Object.entries(overrides)) if (pose[part]) Object.assign(pose[part], patch)
  return pose
}

export function blendPoses(from: Pose, to: Pose, t: number): Pose {
  return Object.fromEntries(Object.entries(to).map(([part, patch]) => {
    const source = from[part]
    const blended: Patch = Object.fromEntries(Object.entries(patch).map(([key, value]) => [
      key, interpolate(source?.[key as keyof Patch] ?? value, value, t),
    ]))
    const wasVisible = source?.visibility ?? true
    const isVisible = patch.visibility ?? true
    if (t > 0 && t < 1 && source && wasVisible !== isVisible) {
      // Hidden parts contribute no opacity, even when their stored opacity is 1.
      blended.visibility = true
      blended.opacity = mix(wasVisible ? Number(source.opacity ?? 1) : 0, isVisible ? Number(patch.opacity ?? 1) : 0, t)
    }
    return [part, blended]
  }))
}

export function sampleTrack(track: Track, time: number): Value | undefined {
  const { keys } = track
  if (!keys.length) return
  const end = keys.findIndex(key => key.time > time)
  if (end < 0) return keys.at(-1)?.value
  if (end === 0) return keys[0].value
  const left = keys[end - 1]
  const right = keys[end]
  const progress = clamp((time - left.time) / (right.time - left.time))
  return interpolate(left.value, right.value, ease(progress, left.ease))
}

function compose(base: Value | undefined, value: Value, weight: number, mode: Blend, scale: boolean) {
  if (base === undefined) return value
  if (mode === 'replace') return typeof value === 'boolean' ? weight >= 0.5 ? value : base : interpolate(base, value, weight)
  if (typeof base === 'number' && typeof value === 'number') return base + value * weight
  if (Array.isArray(base) && Array.isArray(value) && typeof base[0] === 'number' && typeof value[0] === 'number') {
    const x = base[0], y = base[1] as number, dx = value[0], dy = value[1] as number
    return scale ? [x * mix(1, dx, weight), y * mix(1, dy, weight)] : [x + dx * weight, y + dy * weight]
  }
  if (Array.isArray(base) && Array.isArray(value) && Array.isArray(base[0]) && Array.isArray(value[0]) && base.length === value.length) {
    const original = base as [number, number][]
    const delta = value as [number, number][]
    return original.map(([x,y],index): [number, number] => [x + delta[index][0]*weight, y + delta[index][1]*weight])
  }
  return interpolate(base, value, weight)
}

export interface Layer { clip: Clip; time: number; weight?: number; wrap?: boolean }
export function applyLayers(base: Pose, layers: Layer[]): Pose {
  const pose = Object.fromEntries(Object.entries(base).map(([id, patch]) => [id, { ...patch }]))
  const sorted = [...layers].sort((a, b) => a.clip.layer - b.clip.layer || a.clip.priority - b.clip.priority)
  for (const { clip, time, weight = 1, wrap = true } of sorted) {
    const localTime = clip.loop && wrap ? ((time % clip.duration) + clip.duration) % clip.duration : clamp(time, 0, clip.duration)
    const influence = clamp(clip.weight * weight)
    if (!influence) continue
    for (const track of clip.tracks) {
      const patch = pose[track.part]
      const value = sampleTrack(track, localTime)
      if (!patch || value === undefined) continue
      const result = compose(patch[track.channel], value, influence, track.blend ?? clip.blend, track.channel === 'scale')
      patch[track.channel] = track.channel === 'opacity' ? clamp(result as number) : result as Value
    }
  }
  return pose
}

export function sampleClip(project: Project, clip: Clip, time: number, wrap = true): Pose {
  return applyLayers(resolvePose(project, clip.startPose), [{ clip, time, wrap }])
}

export function eventsBetween(clip: Clip, previous: number, next: number) {
  if (next <= previous) return []
  const firstCycle = clip.loop ? Math.max(0, Math.floor(previous / clip.duration)) : 0
  const lastCycle = clip.loop ? Math.max(0, Math.floor(next / clip.duration)) : 0
  const result: { name: string; time: number }[] = []
  for (let cycle = firstCycle; cycle <= lastCycle; cycle++) {
    for (const event of clip.events) {
      const time = event.time + cycle * clip.duration
      if (time > previous && time <= next) result.push({ ...event, time })
    }
  }
  return result.sort((a, b) => a.time - b.time)
}
