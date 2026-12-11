import { project } from 'virtual:black-cat-project'
import { Behavior } from '../animation-core/state-machine.ts'
import { drawSvgParts, geometry, matrixString, svgDocument } from '../svg-renderer/index.ts'
import { attachmentLayers, attachmentPoint } from './attachment-points.ts'

export interface BlackCatOptions {
  initialState?: string
}

export interface AnimationEvent {
  name: string
  time: number
}

export type AttachmentName = 'push-contact' | 'head-top' | 'ground'

export interface AttachmentPoint {
  readonly matrix: readonly [a: number, b: number, c: number, d: number, x: number, y: number]
  readonly visible: boolean
}

export interface AttachmentOptions {
  layer?: 'front' | 'back'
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
  getAttachmentPoint(name: AttachmentName): AttachmentPoint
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
  attach(name: AttachmentName, node: SVGElement, options?: AttachmentOptions): () => void
  pause(): void
  resume(): void
  destroy(): void
}

const states = Object.freeze(project.graph.states.map(state => state.id))
const size = Object.freeze([project.rig.width, project.rig.height] as const)
const anchor = Object.freeze([...project.rig.anchor] as const)
const clips = new Map(project.clips.map(clip => [clip.id, clip]))
const svgNamespace = 'http://www.w3.org/2000/svg'
const attachedNodes = new WeakMap<SVGElement, () => void>()
let instance = 0

function checkAttachmentName(name: AttachmentName) {
  if (!Object.hasOwn(attachmentLayers, name)) throw new RangeError(`Unknown Black Cat attachment point: "${name}".`)
}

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
    getAttachmentPoint(name) {
      checkAttachmentName(name)
      return attachmentPoint(name, geometry(project.rig, behavior.sample()), behavior)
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
  const document = container.ownerDocument
  const element = document.createElementNS(svgNamespace, 'svg')
  const [width, height] = size
  element.setAttribute('viewBox', `0 0 ${width} ${height}`)
  element.setAttribute('width', String(width))
  element.setAttribute('height', String(height))
  element.setAttribute('role', 'img')
  element.setAttribute('aria-label', options.label ?? '小黑猫')
  element.style.display = 'block'
  element.style.width = '100%'
  element.style.height = 'auto'

  const layers = {
    back: document.createElementNS(svgNamespace, 'g'),
    character: document.createElementNS(svgNamespace, 'g'),
    front: document.createElementNS(svgNamespace, 'g'),
  }
  element.append(layers.back, layers.character, layers.front)
  const attachments = new Map<SVGGElement, { name: AttachmentName; detach: () => void }>()
  const prefix = `black-cat-player-${++instance}`
  const advance = player.advance
  let lastFrame = ''
  let frame: number | undefined
  let previousTime: number | undefined
  let destroyed = false

  function render() {
    const parts = geometry(project.rig, behavior.sample())
    const svg = drawSvgParts(parts, prefix)
    if (svg !== lastFrame) {
      layers.character.innerHTML = svg
      lastFrame = svg
    }
    const points = new Map<AttachmentName, AttachmentPoint>()
    for (const [group, { name }] of attachments) {
      const point = points.get(name) ?? attachmentPoint(name, parts, behavior)
      points.set(name, point)
      placeAttachment(group, point)
    }
  }

  function placeAttachment(group: SVGGElement, { matrix, visible }: AttachmentPoint) {
    group.setAttribute('transform', matrixString(matrix))
    if (visible) group.removeAttribute('display')
    else group.setAttribute('display', 'none')
  }

  function attach(name: AttachmentName, node: SVGElement, { layer = attachmentLayers[name] }: AttachmentOptions = {}) {
    checkAttachmentName(name)
    if (destroyed) throw new Error('Cannot attach an SVG node to a destroyed Black Cat.')
    if (layer !== 'front' && layer !== 'back') throw new RangeError(`Unknown Black Cat attachment layer: "${layer}".`)
    if (node.namespaceURI !== svgNamespace || node.contains(element)) throw new TypeError('Black Cat attachments require an SVG node that can be moved into the player.')

    const group = document.createElementNS(svgNamespace, 'g')
    placeAttachment(group, player.getAttachmentPoint(name))
    attachedNodes.get(node)?.()
    group.append(node)
    layers[layer].append(group)
    function detach() {
      if (!attachments.delete(group)) return
      attachedNodes.delete(node)
      if (node.parentNode === group) node.remove()
      group.remove()
    }
    attachments.set(group, { name, detach })
    attachedNodes.set(node, detach)
    return detach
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
    for (const { detach } of attachments.values()) detach()
    element.remove()
  }

  render()
  container.append(element)
  if (options.autoplay !== false) resume()
  return Object.defineProperties(player, {
    element: { value: element, enumerable: true },
    attach: { value: attach, enumerable: true },
    playing: { get: () => frame !== undefined, enumerable: true },
    advance: { value: step, enumerable: true },
    pause: { value: pause },
    resume: { value: resume },
    destroy: { value: destroy },
  }) as MountedBlackCat
}
