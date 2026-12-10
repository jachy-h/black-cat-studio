import { project } from 'virtual:black-cat-project'
import { Behavior } from '../animation-core/state-machine.ts'
import { drawSvg, svgDocument } from '../svg-renderer/index.ts'

export interface BlackCatOptions {
  initialState?: string
}

export interface AnimationEvent {
  name: string
  time: number
}

export interface BlackCat {
  readonly state: string
  readonly destination: string
  readonly states: readonly string[]
  readonly error: string
  readonly size: readonly [width: number, height: number]
  readonly anchor: readonly [x: number, y: number]
  play(state: string): boolean
  playAction(clip: string): boolean
  setExpression(expression: string | null): boolean
  setLayer(clip: string, enabled?: boolean): boolean
  setFlag(name: string, enabled?: boolean): void
  advance(milliseconds: number): readonly AnimationEvent[]
  svg(): string
}

export interface MountOptions extends BlackCatOptions {
  label?: string
  autoplay?: boolean
  onEvent?: (event: AnimationEvent) => void
}

export interface MountedBlackCat extends BlackCat {
  readonly element: SVGSVGElement
  readonly playing: boolean
  pause(): void
  resume(): void
  destroy(): void
}

const states = Object.freeze(project.graph.states.map(state => state.id))
const size = Object.freeze([project.rig.width, project.rig.height] as const)
const anchor = Object.freeze([...project.rig.anchor] as const)
const clips = new Map(project.clips.map(clip => [clip.id, clip]))
let instance = 0

function createPlayer({ initialState = project.graph.initial }: BlackCatOptions) {
  if (!states.includes(initialState)) throw new Error(`Unknown Black Cat state: "${initialState}".`)
  const behavior = new Behavior(project, initialState)
  let actionError = ''
  const player: BlackCat = {
    get state() { return behavior.state },
    get destination() { return behavior.destination },
    get error() { return actionError },
    states, size, anchor,
    play(id) {
      const state = states.includes(id) ? id : project.graph.states.find(state => state.clip === id)?.id
      if (state) {
        const accepted = behavior.trigger(state)
        actionError = behavior.error
        return accepted
      }
      if (clips.get(id)?.category === 'action') return player.playAction(id)
      actionError = `Unknown Black Cat state or action: "${id}".`
      return false
    },
    playAction(id) {
      const clip = clips.get(id)
      if (clip?.category === 'action' && behavior.playAction(id)) {
        actionError = ''
        return true
      }
      actionError = clip?.category === 'action'
        ? `"${id}" requires the "${clip.startPose}" pose and an available action slot.`
        : `Unknown Black Cat one-shot action: "${id}".`
      return false
    },
    setExpression(id) {
      if (id !== null && clips.get(id)?.category !== 'expression') {
        actionError = `Unknown Black Cat expression: "${id}".`
        return false
      }
      behavior.overlayIds = [...behavior.overlayIds.filter(layer => clips.get(layer)?.category !== 'expression'), ...(id === null ? [] : [id])]
      actionError = ''
      return true
    },
    setLayer(id, enabled = true) {
      const clip = clips.get(id)
      if (clip?.category !== 'local' && clip?.category !== 'effect') {
        actionError = `Unknown Black Cat local action or effect: "${id}".`
        return false
      }
      const layers = new Set(behavior.overlayIds)
      if (enabled) {
        if (!clip.loop && layers.has(id)) behavior.overlayIds = behavior.overlayIds.filter(layer => layer !== id)
        layers.add(id)
      } else layers.delete(id)
      behavior.overlayIds = [...layers]
      actionError = ''
      return true
    },
    setFlag(name, enabled = true) {
      if (enabled) behavior.flags.add(name)
      else behavior.flags.delete(name)
    },
    advance(milliseconds) {
      if (!Number.isFinite(milliseconds) || milliseconds < 0) throw new RangeError('Black Cat elapsed time must be finite and nonnegative.')
      behavior.advance(milliseconds)
      return behavior.events
    },
    svg() { return svgDocument(project.rig, behavior.sample()) },
  }
  return { player, behavior }
}

export function createBlackCat(options: BlackCatOptions = {}): BlackCat {
  return createPlayer(options).player
}

export function mountBlackCat(target: Element | string, options: MountOptions = {}): MountedBlackCat {
  const container = typeof target === 'string' ? document.querySelector(target) : target
  if (!container) throw new Error(`Black Cat mount target was not found: "${target}".`)
  const page = container.ownerDocument.defaultView
  if (!page) throw new Error('Black Cat requires a browser document to mount.')
  const { player, behavior } = createPlayer(options)
  const element = container.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const [width, height] = size
  element.setAttribute('viewBox', `0 0 ${width} ${height}`)
  element.setAttribute('width', String(width))
  element.setAttribute('height', String(height))
  element.setAttribute('role', 'img')
  element.setAttribute('aria-label', options.label ?? '小黑猫')
  element.style.display = 'block'
  element.style.width = '100%'
  element.style.height = 'auto'

  const prefix = `black-cat-player-${++instance}`
  const advance = player.advance
  let lastFrame = ''
  let frame: number | undefined
  let previousTime: number | undefined
  let destroyed = false

  function render() {
    const svg = drawSvg(project.rig, behavior.sample(), prefix)
    if (svg !== lastFrame) {
      element.innerHTML = svg
      lastFrame = svg
    }
  }

  function step(milliseconds: number) {
    if (destroyed) return []
    const events = advance(milliseconds)
    render()
    for (const event of events) options.onEvent?.(event)
    return events
  }

  function tick(now: number) {
    frame = page!.requestAnimationFrame(tick)
    const elapsed = previousTime === undefined ? 0 : Math.min(100, now - previousTime)
    previousTime = now
    step(elapsed)
  }

  function pause() {
    if (frame !== undefined) page!.cancelAnimationFrame(frame)
    frame = undefined
    previousTime = undefined
  }

  function resume() {
    if (!destroyed && frame === undefined) frame = page!.requestAnimationFrame(tick)
  }

  function destroy() {
    pause()
    destroyed = true
    element.remove()
  }

  render()
  container.append(element)
  if (options.autoplay !== false) resume()
  return Object.defineProperties(player, {
    element: { value: element, enumerable: true },
    playing: { get: () => frame !== undefined, enumerable: true },
    advance: { value: step, enumerable: true },
    pause: { value: pause },
    resume: { value: resume },
    destroy: { value: destroy },
  }) as MountedBlackCat
}
