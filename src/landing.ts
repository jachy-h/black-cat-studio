import { Behavior } from '../packages/animation-core/state-machine.ts'
import { drawSvg } from '../packages/svg-renderer/index.ts'
import { defaultProject as project } from './project'
import './landing.css'

const playground = document.querySelector<HTMLElement>('[data-player]')!
const stage = document.querySelector<SVGSVGElement>('#cat')!
const status = document.querySelector<HTMLOutputElement>('#cat-status')!
const playback = document.querySelector<HTMLButtonElement>('#playback')!
const reset = document.querySelector<HTMLButtonElement>('#reset')!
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

function paint() {
  const markup = drawSvg(project.rig, actor.sample(), 'landing-cat')
  if (markup !== lastSvg) {
    stage.innerHTML = markup
    lastSvg = markup
  }
  const selected = waiting ?? gesture?.id ?? actor.destination
  playground.dataset.state = actor.state
  playground.dataset.destination = actor.destination
  playground.dataset.action = selected
  playground.dataset.gesture = gesture?.id ?? ''
  const label = labels.get(selected) ?? '站立'
  const message = frame === undefined ? `${label} · 已暂停` : waiting ? `准备${label}` : label
  if (status.value !== message) {
    status.value = message
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.move === selected))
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
  actor.advance(elapsed)
  if (gesture) {
    gesture.remaining -= elapsed
    if (gesture.remaining <= 0) {
      actor.overlayIds = []
      gesture = undefined
    }
  }
  startGesture()
  frame = window.requestAnimationFrame(tick)
  paint()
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

for (const button of buttons) {
  button.disabled = false
  button.addEventListener('click', () => select(button.dataset.move!))
}
playback.disabled = false
playback.addEventListener('click', () => setPlaying(frame === undefined))
reset.disabled = false
reset.addEventListener('click', () => {
  waiting = undefined
  gesture = undefined
  actor.overlayIds = []
  if (frame === undefined) actor = new Behavior(project)
  else actor.trigger(project.graph.initial)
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
