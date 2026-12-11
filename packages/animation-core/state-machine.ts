import { applyLayers, blendPoses, clamp, ease, eventsBetween, resolvePose, sampleClip, type Layer } from './sampling.ts'
import type { Clip, Edge, Graph, Pose, Project, State } from './types.ts'

const allowed = (edge: Edge, flags: ReadonlySet<string>) => !edge.condition || edge.condition === 'clip-ended' || flags.has(edge.condition)
const at = (time: number, point: number) => Math.abs(time - point) < 0.000001

export function findPath(graph: Graph, from: string, to: string, flags: ReadonlySet<string> = new Set()): Edge[] | undefined {
  if (!graph.states.some(state => state.id === from) || !graph.states.some(state => state.id === to)) return
  const queue: { id: string; edges: Edge[] }[] = [{ id: from, edges: [] }]
  const visited = new Set([from])
  for (const { id, edges } of queue) {
    if (id === to) return edges
    for (const edge of graph.edges) {
      if (edge.from !== id || visited.has(edge.to) || !allowed(edge, flags)) continue
      visited.add(edge.to)
      queue.push({ id: edge.to, edges: [...edges, edge] })
    }
  }
}

interface Transition {
  edge: Edge
  clip?: Clip
  time: number
  duration: number
  blend: number
  from: Pose
  fadeOutScales: [part: string, scale: number][]
}

const actionBlend = 110

export class Behavior {
  project: Project
  state: string
  time = 0
  active?: Transition
  queue: Edge[] = []
  pending?: string
  flags = new Set<string>()
  error = ''
  events: { name: string; time: number }[] = []
  private clock = 0
  private overlays = new Map<string, number>()
  private action?: Clip
  private actionFrom?: Pose

  constructor(project: Project, starting = project.graph.initial) {
    this.project = project
    this.state = starting
  }

  get overlayIds() { return [...this.overlays.keys()] }
  set overlayIds(ids: string[]) {
    this.overlays = new Map(ids.map(id => [id, this.overlays.get(id) ?? this.clock]))
  }

  get current() { return this.project.graph.states.find(state => state.id === this.state)! }
  get destination() { return this.pending ?? this.queue.at(-1)?.to ?? this.active?.edge.to ?? this.state }
  get currentClip() { return this.action ?? this.clip(this.current.clip) }
  get transitioning() { return this.active?.edge }
  private clip(id?: string) { return this.project.clips.find(clip => clip.id === id) }

  private stateLayers(state: State, time: number, overlays: string[]): Layer[] {
    const layers: Layer[] = []
    const manual = overlays.flatMap(id => {
      const clip = this.clip(id)
      if (!clip || (clip.startPose === 'run' && state.id !== 'run')) return []
      const time = this.clock - (this.overlays.get(id) ?? this.clock)
      if (!clip.loop && time > clip.duration) return []
      const fade = Math.min(110, clip.duration / 4)
      const weight = clamp(Math.min(time / fade, clip.loop ? 1 : (clip.duration - time) / fade))
      return [{ clip, time, weight }]
    })
    const expressionWeight = Math.max(0, ...manual.filter(layer => layer.clip.layer === 3).map(layer => layer.weight))
    for (const id of state.layers ?? []) {
      const clip = this.clip(id)
      if (!clip || manual.some(layer => layer.clip.id === id)) continue
      layers.push({ clip, time, weight: clip.layer === 3 ? 1 - expressionWeight : 1 })
    }
    layers.push(...manual)
    return layers
  }

  private statePose(state: State, time: number, action?: Clip, overlays: string[] = []) {
    const main = action ?? this.clip(state.clip)
    const layers = this.stateLayers(state, time, overlays)
    if (main) layers.unshift({ clip: main, time })
    return applyLayers(resolvePose(this.project, state.pose), layers)
  }

  get actionLayers(): readonly Layer[] {
    const layers = this.stateLayers(this.current, this.time, this.overlayIds)
    if (this.action) {
      const fade = Math.min(actionBlend, this.action.duration / 2)
      const weight = ease(clamp(Math.min(this.time, this.action.duration - this.time) / fade), 'inOut')
      layers.push({ clip: this.action, time: this.time, weight })
    }
    return layers
  }

  sample(): Pose {
    const transition = this.active
    if (!transition) {
      const pose = this.statePose(this.current, this.time, this.action, this.overlayIds)
      if (!this.action || !this.actionFrom) return pose
      const blend = Math.min(actionBlend, this.action.duration / 2)
      if (this.time < blend) return blendPoses(this.actionFrom, pose, ease(this.time / blend, 'inOut'))
      const remaining = this.action.duration - this.time
      if (remaining >= blend) return pose
      const target = this.statePose(this.current, 0, undefined, this.overlayIds)
      return blendPoses(pose, target, ease(clamp(1 - remaining / blend), 'inOut'))
    }
    const next = this.project.graph.states.find(state => state.id === transition.edge.to)!
    if (!transition.clip) {
      const target = this.statePose(next, 0, undefined, this.overlayIds)
      return blendPoses(transition.from, target, ease(clamp(transition.time / transition.duration), 'inOut'))
    }
    let pose = sampleClip(this.project, transition.clip, transition.time, false)
    for (const [part, scale] of transition.fadeOutScales) {
      if (pose[part].visibility) pose[part].opacity = clamp(Number(pose[part].opacity) * scale)
    }
    const blend = Math.min(transition.blend, transition.duration / 2)
    if (blend && transition.time < blend) pose = blendPoses(transition.from, pose, ease(transition.time / blend, 'inOut'))
    if (blend && transition.duration - transition.time < blend) {
      const target = this.statePose(next, 0, undefined, this.overlayIds)
      pose = blendPoses(pose, target, ease(1 - (transition.duration - transition.time) / blend, 'inOut'))
    }
    return pose
  }

  private start(from = this.sample()) {
    const edge = this.queue.shift()
    if (!edge) return
    const clip = this.clip(edge.clip)
    const blend = Math.max(1, edge.blend)
    const fadeOutScales: Transition['fadeOutScales'] = []
    if (clip && this.active?.edge.from === edge.to) {
      for (const { part, channel, keys } of clip.tracks) {
        if (channel !== 'visibility' || keys[0]?.value !== true || keys.at(-1)?.value !== false) continue
        const source = from[part]
        if (!source) continue
        const opacity = clip.tracks.find(track => track.part === part && track.channel === 'opacity')
        const initial = Number(opacity?.keys[0]?.value ?? 1)
        const captured = source.visibility ? Number(source.opacity) : 0
        // Reversing an unfinished entrance releases only the opacity already visible.
        if (captured < initial) fadeOutScales.push([part, captured / initial])
      }
    }
    this.active = { edge, clip, time: 0, duration: clip?.duration ?? blend, blend, from, fadeOutScales }
  }

  trigger(target: string) {
    const fromState = this.active?.edge.to ?? this.state
    const edges = findPath(this.project.graph, fromState, target, this.flags)
    if (!edges) {
      this.error = `没有可用路径 ${fromState} → ${target}。检查状态与转换条件。`
      return false
    }
    this.error = ''
    if (target === this.destination && !this.action) return true
    const clip = this.active ? this.active.clip : this.currentClip
    const time = this.active?.time ?? this.time
    const phase = clip?.loop ? time % clip.duration : time
    if (clip && phase < clip.duration && (clip.interrupt === 'locked' || (clip.interrupt === 'safe' && !clip.interruptAt.some(point => at(phase, point))))) {
      this.pending = target
      this.queue = []
      return true
    }
    const forward = this.sample()
    this.pending = undefined
    this.queue = edges
    if (!edges.length && this.active) return true
    if (!edges.length && this.action) this.queue = [{ from: this.state, to: this.state, blend: actionBlend }]
    this.state = fromState
    this.action = undefined
    this.actionFrom = undefined
    this.start(forward)
    return true
  }

  playAction(id: string) {
    const clip = this.clip(id)
    if (this.active || !clip || clip.startPose !== this.current.pose) return false
    if (this.action && this.time < this.action.duration && this.action.interrupt !== 'immediate') return false
    this.actionFrom = this.sample()
    this.action = clip
    this.time = 0
    return true
  }

  private deltaToExit(clip: Clip | undefined, time: number, activeDuration: number) {
    if (!this.pending || !clip) return activeDuration - time
    if (clip.interrupt === 'locked') return activeDuration - time
    const phase = clip.loop ? time % clip.duration : time
    const safe = clip.interruptAt.find(point => point > phase && !at(point, phase))
    return Math.min(activeDuration - time, safe !== undefined ? safe - phase : clip.duration - phase)
  }

  advance(delta: number) {
    this.events = []
    let remaining = Math.max(0, delta)
    while (remaining > 0) {
      const active = this.active
      const clip = active ? active.clip : this.currentClip
      const time = active?.time ?? this.time
      const duration = active?.duration ?? (clip && !clip.loop ? clip.duration : Infinity)
      const step = Math.min(remaining, this.deltaToExit(clip, time, duration))
      this.clock += step
      if (clip) this.events.push(...eventsBetween(clip, time, time + step))
      if (active) active.time += step
      else this.time += step
      remaining -= step
      const nextTime = time + step
      if (nextTime >= duration) {
        const finished = this.sample()
        if (active) {
          this.state = active.edge.to
          this.time = 0
          this.active = undefined
        } else {
          this.action = undefined
          this.actionFrom = undefined
          this.time = 0
          const exit = this.project.graph.edges.find(edge => edge.from === this.state && edge.condition === 'clip-ended')
          if (exit) this.queue = [exit, ...this.queue]
        }
        if (this.pending) {
          const target = this.pending
          this.pending = undefined
          this.queue = findPath(this.project.graph, this.state, target, this.flags) ?? []
        }
        this.start(finished)
      } else if (this.pending && clip && nextTime > time && (clip.interruptAt.some(point => at(clip.loop ? nextTime % clip.duration : nextTime, point)) || (clip.loop && (at(nextTime % clip.duration, 0) || at(nextTime % clip.duration, clip.duration))))) {
        const target = this.pending
        this.pending = undefined
        this.trigger(target)
      } else break
    }
  }
}
