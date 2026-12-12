import { advancePointerTracking, applyPointerTracking, pointerTrackingDefaults, type PointerTrackingFrame } from '../packages/animation-core/pointer-tracking.ts'
import { Behavior } from '../packages/animation-core/state-machine.ts'
import { prepareCharacter } from '../packages/animation-core/character.ts'
import { NaturalController, naturalBehaviors, type NaturalAction } from '../packages/animation-core/natural-controller.ts'
import { drawSvg, facingTransform, matrixString, type Facing } from '../packages/svg-renderer/index.ts'
import { watchPointer } from '../packages/svg-renderer/pointer-input.ts'
import { defaultProject as project } from './project'
import './landing.css'

const playground = document.querySelector<HTMLElement>('[data-player]')!
const stage = document.querySelector<SVGSVGElement>('#cat')!
const character = document.querySelector<SVGGElement>('#cat-character')!
const status = document.querySelector<HTMLOutputElement>('#cat-status')!
const playback = document.querySelector<HTMLButtonElement>('#playback')!
const reset = document.querySelector<HTMLButtonElement>('#reset')!
const faceLeft = document.querySelector<HTMLButtonElement>('#face-left')!
const tracking = document.querySelector<HTMLButtonElement>('#pointer-tracking')!
const naturalButton = document.querySelector<HTMLButtonElement>('#natural-mode')!
const naturalControls = document.querySelector<HTMLElement>('#natural-controls')!
const naturalSpeed = document.querySelector<HTMLInputElement>('#natural-speed')!
const naturalBehavior = document.querySelector<HTMLSelectElement>('#natural-behavior')!
const naturalPlay = document.querySelector<HTMLButtonElement>('#natural-play')!
const naturalTrack = document.querySelector<SVGPathElement>('#natural-track')!
const buttons = [...document.querySelectorAll<HTMLButtonElement>('[data-move]')]
const labels = new Map(buttons.map(button => [button.dataset.move!, button.textContent!.trim()]))
const states = new Map(project.graph.states.map(state => [state.id, state]))
const clips = new Map(project.clips.map(clip => [clip.id, clip]))
const motion = window.matchMedia('(prefers-reduced-motion: reduce)')

let actor = new Behavior(project)
let waiting: string | undefined
let gesture: { id: string; remaining: number } | undefined
let frame: number | undefined
let previousTime: number | undefined
let lastSvg = ''
let facing: Facing = 'right'
let pointer: ReturnType<typeof watchPointer> | undefined
let trackingFrame: PointerTrackingFrame | undefined
let natural: NaturalController | undefined
const gaitNames: Record<string, string> = { idle: '站立', walk: '慢走', trot: '小跑', gallop: '快跑' }

function paint(pose = actor.sample()) {
  const naturalFrame = natural?.sample()
  naturalTrack.toggleAttribute('hidden', !naturalFrame?.isGait || !natural || natural.gait.settled)
  if (natural) naturalTrack.setAttribute('stroke-dashoffset', String((facing === 'left' ? -1 : 1) * (natural.gait.x % 24)))
  const markup = drawSvg(project.rig, naturalFrame?.pose ?? applyPointerTracking(pose, trackingFrame), 'landing-cat')
  if (markup !== lastSvg) {
    character.innerHTML = markup
    lastSvg = markup
  }
  const selected = naturalFrame ? naturalFrame.action ?? naturalFrame.state : waiting ?? gesture?.id ?? actor.destination
  playground.dataset.state = naturalFrame?.state ?? actor.state
  playground.dataset.destination = naturalFrame?.state ?? actor.destination
  playground.dataset.action = selected
  playground.dataset.gesture = gesture?.id ?? ''
  const label = naturalFrame ? naturalBehaviors.find(item => item.id === naturalFrame.action)?.name ??
    (natural && natural.gait.targetSpeed === 0 && natural.gait.speed > 0 ? '减速' : gaitNames[selected] ?? labels.get(selected) ?? '站立')
    : labels.get(selected) ?? '站立'
  const message = frame === undefined ? `${label} · 已暂停` : waiting ? `准备${label}` : label
  if (status.value !== message) {
    status.value = message
  }
  for (const button of buttons) {
    const pressed = String(!naturalFrame && button.dataset.move === selected)
    if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed)
  }
}

function startGesture() {
  if (!waiting || actor.transitioning || actor.destination !== actor.state) return
  const clip = clips.get(waiting)!
  if (actor.current.pose !== clip.startPose) return
  if (clip.category === 'action' && !actor.playAction(clip.id)) return
  if (clip.category === 'local' && actor.currentClip?.category === 'action') return
  if (clip.category === 'local') actor.overlayIds = [clip.id]
  gesture = { id: clip.id, remaining: clip.duration }
  waiting = undefined
}

function tick(now: number) {
  const elapsed = previousTime === undefined ? 0 : Math.min(100, now - previousTime)
  previousTime = now
  if (natural) {
    natural.setLook(pointer?.point(character))
    natural.advance(elapsed)
    frame = window.requestAnimationFrame(tick)
    paint()
    return
  }
  actor.advance(elapsed)
  if (gesture) {
    gesture.remaining -= elapsed
    if (gesture.remaining <= 0) {
      actor.overlayIds = []
      gesture = undefined
    }
  }
  startGesture()
  const pose = actor.sample()
  if (pointer || trackingFrame) {
    trackingFrame = advancePointerTracking(trackingFrame, actor, pose, pointer?.point(character), pointerTrackingDefaults, elapsed)
  }
  frame = window.requestAnimationFrame(tick)
  paint(pose)
}

function setPlaying(next: boolean) {
  if (next && frame === undefined) frame = window.requestAnimationFrame(tick)
  if (!next && frame !== undefined) {
    window.cancelAnimationFrame(frame)
    frame = undefined
    previousTime = undefined
  }
  playback.textContent = next ? '暂停' : '继续播放'
  paint()
}

function select(id: string) {
  if (natural) toggleNatural(false)
  waiting = undefined
  gesture = undefined
  actor.overlayIds = []
  if (states.has(id)) {
    actor.trigger(id)
  } else {
    const clip = clips.get(id)!
    waiting = id
    if (actor.current.pose !== clip.startPose || actor.transitioning || actor.destination !== actor.state) {
      const target = [...states.values()].find(state => state.pose === clip.startPose)
      if (target) actor.trigger(target.id)
    }
    startGesture()
  }
  setPlaying(true)
}

function toggleNatural(enabled: boolean) {
  const setup = enabled ? prepareCharacter(project) : undefined
  natural = setup ? new NaturalController(project, setup) : undefined
  naturalSpeed.value = '0'
  naturalButton.setAttribute('aria-pressed', String(Boolean(natural)))
  naturalControls.hidden = !natural
  waiting = undefined
  gesture = undefined
  actor.overlayIds = []
  trackingFrame = undefined
  paint()
}

function setNaturalSpeed(speed: number) {
  if (!natural) return
  naturalSpeed.value = String(speed)
  natural.setSpeed(speed)
  setPlaying(true)
}

naturalButton.disabled = false
naturalButton.addEventListener('click', () => toggleNatural(!natural))
naturalSpeed.addEventListener('input', () => setNaturalSpeed(naturalSpeed.valueAsNumber))
for (const preset of document.querySelectorAll<HTMLButtonElement>('[data-natural-speed]')) {
  preset.addEventListener('click', () => setNaturalSpeed(Number(preset.dataset.naturalSpeed)))
}
for (const behavior of naturalBehaviors) naturalBehavior.add(new Option(behavior.name, behavior.id))
naturalPlay.addEventListener('click', () => {
  if (!natural?.play(naturalBehavior.value as NaturalAction)) return
  naturalSpeed.value = '0'
  setPlaying(true)
})

for (const button of buttons) {
  button.disabled = false
  button.addEventListener('click', () => select(button.dataset.move!))
}
playback.disabled = false
playback.addEventListener('click', () => setPlaying(frame === undefined))
faceLeft.disabled = false
faceLeft.addEventListener('click', () => {
  facing = facing === 'right' ? 'left' : 'right'
  const transform = facingTransform(project.rig, facing)
  if (transform) character.setAttribute('transform', matrixString(transform))
  else character.removeAttribute('transform')
  faceLeft.setAttribute('aria-pressed', String(facing === 'left'))
})
tracking.disabled = false
tracking.addEventListener('click', () => {
  if (pointer) {
    pointer.dispose()
    pointer = undefined
  } else {
    pointer = watchPointer(stage, pointerTrackingDefaults.scope)
  }
  tracking.setAttribute('aria-pressed', String(Boolean(pointer)))
})
reset.disabled = false
reset.addEventListener('click', () => {
  if (natural) {
    toggleNatural(true)
    return
  }
  waiting = undefined
  gesture = undefined
  actor.overlayIds = []
  if (frame === undefined) {
    actor = new Behavior(project)
    trackingFrame = undefined
  } else actor.trigger(project.graph.initial)
  paint()
})
motion.addEventListener('change', event => { if (event.matches) setPlaying(false) })

const preview = document.querySelector<SVGSVGElement>('#embed-cat')!
const sleeper = new Behavior(project, 'sleep')
sleeper.advance(360)
preview.innerHTML = drawSvg(project.rig, sleeper.sample(), 'embedded-cat')
preview.parentElement!.hidden = false
const localHosts = new Set(['localhost', '127.0.0.1', '[::1]'])
for (const link of document.querySelectorAll<HTMLElement>('[data-studio-link]')) link.hidden = !localHosts.has(location.hostname)
setPlaying(!motion.matches)
