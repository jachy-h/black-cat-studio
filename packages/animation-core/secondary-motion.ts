import { clamp } from './sampling.ts'
import type { Point, Pose } from './types.ts'

function spring(state: { value: number; velocity: number }, target: number, frequency: number, dt: number) {
  const acceleration = (target - state.value) * frequency ** 2 - 1.7 * frequency * state.velocity
  state.velocity += acceleration * dt
  state.value += state.velocity * dt
}

export class SecondaryMotion {
  private seed: number
  private blinkAt: number
  private earAt: number
  private time = 0
  private tail = { value: 0, velocity: 0 }
  private gazeX = { value: 0, velocity: 0 }
  private gazeY = { value: 0, velocity: 0 }
  private earSide = 1

  constructor(seed: number) {
    this.seed = seed >>> 0
    this.blinkAt = 1300 + 1840 * this.next()
    this.earAt = 1800 + 3700 * this.next()
  }

  private next() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0
    return this.seed / 4294967296
  }

  advance(speed: number, acceleration: number, look?: Point) {
    const dt = .01
    this.time += 10
    if (this.time > this.blinkAt + 230) this.blinkAt = this.time + 1750 + 2820 * this.next()
    if (this.time > this.earAt + 560) {
      this.earAt = this.time + 2800 + 5600 * this.next()
      this.earSide *= -1
    }
    const active = clamp(speed / 70)
    const sway = Math.sin(this.time / 330) * (1.6 + 5 * active)
    spring(this.tail, sway - acceleration * .11, 12, dt)
    spring(this.gazeX, look ? clamp((look[0] - 134) / 35, -1, 1) : 0, 24, dt)
    spring(this.gazeY, look ? clamp((look[1] - 53) / 50, -1, 1) : 0, 24, dt)
  }

  sample(speed: number, asleep = false) {
    const earPhase = clamp((this.time - this.earAt) / 560)
    const flick = Math.sin(earPhase * Math.PI) ** 2 * (asleep ? 2.5 : 7) * this.earSide
    const blinkPhase = clamp((this.time - this.blinkAt) / 210)
    return {
      rotations: {
        Head: this.gazeY.value * 3 + this.gazeX.value * 2,
        Tail1: this.tail.value * .6,
        Tail2: this.tail.value,
        Tail3: this.tail.value * 1.3,
        EarLeft: flick,
        EarRight: flick * -.46,
      },
      breath: (.5 - .5 * Math.cos(this.time / 420)) * (1 - clamp(speed / 75)) * .65,
      blink: Math.sin(blinkPhase * Math.PI) ** 2,
      gaze: [this.gazeX.value, this.gazeY.value] as Point,
    }
  }
}

export function applyNaturalFace(pose: Pose, { blink, gaze }: { blink: number; gaze: Point }, weight = 1) {
  const result = { ...pose }
  for (const side of ['Left', 'Right']) {
    const eye = `Eye${side}`, pupil = `Pupil${side}`
    if (!pose[eye] || !pose[pupil]) continue
    const { scale = [1, 1] } = pose[eye]
    const [x, y] = scale as Point
    const [dx, dy] = (pose[pupil].position as Point) ?? [0, 0]
    result[eye] = { ...pose[eye], scale: [x, y * (1 - blink * weight * .94)] }
    result[pupil] = { ...pose[pupil], position: [dx + gaze[0] * weight * (side === 'Left' ? 3.1 : 2), dy + gaze[1] * weight * 2] }
  }
  return result
}
