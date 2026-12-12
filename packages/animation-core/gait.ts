import type { PreparedCharacter } from './character.ts'
import { solveFeet, type FootTargets } from './kinematics.ts'
import { clamp } from './sampling.ts'
import { catLegs, forwardKinematics, limbBones, type CatLeg, type SkeletonPose } from './skeleton.ts'
import type { Point } from './types.ts'

export type GaitName = 'walk' | 'trot' | 'gallop'

export interface MotionDefinition {
  version: 1
  acceleration: number
  deceleration: number
  frequency: number
  stride: number
  clearance: number
  seed: number
  transitionMs?: number
}

export const motionDefaults: MotionDefinition = {
  version: 1, acceleration: 105, deceleration: 125, frequency: 1, stride: 1, clearance: 1, seed: 291,
}

export const gaitSpeeds = { walk: 25, trot: 45, gallop: 77 } as const
const profiles = [
  { speed: gaitSpeeds.walk, frequency: 1.8, stance: .72, lift: 10, offset: [0, .5, .2, .7] },
  { speed: gaitSpeeds.trot, frequency: 2.3, stance: .58, lift: 13, offset: [0, .5, .5, 0] },
  { speed: gaitSpeeds.gallop, frequency: 2.75, stance: .37, lift: 19, offset: [0, .09, .49, .58] },
]

const fixedStep = 10
const wrap = (value: number) => ((value % 1) + 1) % 1
const linear = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (t: number) => t * t * (3 - 2 * t)
const approach = (value: number, destination: number, step: number) =>
  value + clamp(destination - value, -step, step)

function profile(speed: number) {
  const [slow, fast] = speed < gaitSpeeds.trot ? profiles.slice(0, 2) : profiles.slice(1)
  const amount = smooth(clamp((speed - slow.speed) / (fast.speed - slow.speed)))
  return {
    frequency: linear(slow.frequency, fast.frequency, amount),
    stance: linear(slow.stance, fast.stance, amount),
    lift: linear(slow.lift, fast.lift, amount),
    offset: slow.offset.map((start, index) => wrap(start + (wrap(fast.offset[index] - start + .5) - .5) * amount)),
  }
}

interface Foot {
  rest: Point
  world: Point
  start: Point
  end: Point
  offset: number
  progress: number
  swinging: boolean
  ready: boolean
}

export function validateMotion(settings: MotionDefinition) {
  const inRange = (value: number, low: number, high: number) => Number.isFinite(value) && value >= low && value <= high
  if (settings?.version !== 1 || !inRange(settings.acceleration, 20, 250) || !inRange(settings.deceleration, 20, 250) ||
      !inRange(settings.frequency, .8, 1.5) || !inRange(settings.stride, .55, 1.2) ||
      !inRange(settings.clearance, .5, 1.4) || !Number.isInteger(settings.seed) || !inRange(settings.seed, 0, 0xffffffff) ||
      (settings.transitionMs !== undefined && !inRange(settings.transitionMs, 40, 600))) {
    throw new Error('自然运动参数无效。')
  }
}

export class GaitMotion {
  readonly setup: PreparedCharacter
  settings: MotionDefinition
  speed = 0
  targetSpeed = 0
  x = 0
  time = 0
  acceleration = 0
  phase = 0
  private pending = 0
  private height = 0
  private feet = new Map<CatLeg, Foot>()

  constructor(setup: PreparedCharacter, settings = motionDefaults) {
    validateMotion(settings)
    this.setup = setup
    this.settings = { ...settings }
    const frame = forwardKinematics(setup.skeleton)
    for (const [index, leg] of catLegs.entries()) {
      const foot = frame.get(limbBones(leg).paw)
      if (!foot) continue
      this.feet.set(leg, { rest: foot.pivot, world: foot.pivot, start: foot.pivot, end: foot.pivot,
        offset: profiles[0].offset[index], progress: 0, swinging: false, ready: true })
    }
  }

  setSpeed(value: number) {
    if (Number.isFinite(value)) this.targetSpeed = clamp(value, 0, 88)
  }

  get gait(): GaitName {
    if (this.speed < 35) return 'walk'
    if (this.speed < 62) return 'trot'
    return 'gallop'
  }

  get settled() {
    return this.speed === 0 && [...this.feet.values()].every(foot =>
      !foot.swinging && Math.abs(foot.world[0] - foot.rest[0] - this.x) <= .1)
  }

  advance(delta: number, onStep?: () => void) {
    if (!Number.isFinite(delta) || delta <= 0) return
    this.pending += delta
    while (this.pending + 1e-7 >= fixedStep) {
      this.pending -= fixedStep
      this.step(fixedStep / 1000)
      onStep?.()
    }
  }

  private step(dt: number) {
    const oldSpeed = this.speed
    const maximumSpeed = gaitSpeeds.gallop * 1.15 * Math.min(1, this.settings.frequency / .95)
    const goal = Math.min(maximumSpeed, this.targetSpeed)
    this.speed = approach(this.speed, goal, (oldSpeed < goal ? this.settings.acceleration : this.settings.deceleration) * dt)
    this.acceleration = (this.speed - oldSpeed) / dt
    this.x += (this.speed + oldSpeed) * .5 * dt
    this.time += dt * 1000
    const gait = profile(this.speed)
    const strength = clamp(this.speed / 24)
    const frequency = gait.frequency * this.settings.frequency / this.settings.stride
    this.phase = wrap(this.phase + dt * frequency * Math.min(1, this.speed / 9))
    const lift = this.speed < 1 ? 5 : gait.lift * this.settings.clearance * (.5 + .5 * strength)
    const airborne = [...this.feet.values()].every(foot => foot.swinging)
    const nextHeight = strength * (3.75 + 1.25 * Math.sin(4 * Math.PI * this.phase)) - (airborne ? 3 : 0)
    this.height = approach(this.height, this.speed === 0 ? 0 : nextHeight, dt * 34)
    if (this.speed === 0 && this.targetSpeed === 0) {
      const settling = [...this.feet.values()].find(foot => foot.swinging) ??
        [...this.feet.values()].find(foot => Math.abs(foot.world[0] - foot.rest[0] - this.x) > .1)
      if (settling) {
        if (!settling.swinging) this.startSwing(settling, [settling.rest[0] + this.x, settling.rest[1]])
        else settling.end = [settling.rest[0] + this.x, settling.rest[1]]
        this.swing(settling, dt / .16, 5)
      }
      for (const foot of this.feet.values()) if (foot.swinging && foot !== settling) this.swing(foot, dt / .16, 5)
      for (const foot of this.feet.values()) foot.ready = true
      return
    }
    for (const [index, leg] of catLegs.entries()) {
      const foot = this.feet.get(leg)
      if (!foot) continue
      foot.offset = wrap(foot.offset + clamp(wrap(gait.offset[index] - foot.offset + .5) - .5, -.45 * dt, .45 * dt))
      const phase = wrap(this.phase + foot.offset)
      const excursion = foot.world[0] - this.x - foot.rest[0]
      const swingDuration = (1 - gait.stance) / frequency
      if (phase < gait.stance) foot.ready = true
      if (!foot.swinging && ((foot.ready && phase >= gait.stance) || excursion < -12.5) && this.speed > .1) {
        const lead = clamp(this.speed * (swingDuration + .5 * gait.stance / frequency), 0, 25)
        const step = Math.min(lead, 12 + this.speed * swingDuration)
        this.startSwing(foot, [this.x + foot.rest[0] + step, foot.rest[1]])
        foot.ready = false
      }
      if (foot.swinging) this.swing(foot, dt / swingDuration, lift)
    }
  }

  private startSwing(foot: Foot, end: Point) {
    foot.swinging = true
    foot.start = foot.world
    foot.end = end
    foot.progress = 0
  }

  private swing(foot: Foot, delta: number, lift: number) {
    foot.progress = clamp(foot.progress + delta)
    const t = foot.progress
    foot.world = [linear(foot.start[0], foot.end[0], smooth(t)), linear(foot.start[1], foot.end[1], smooth(t)) - lift * Math.sin(Math.PI * t) ** 2]
    if (t === 1) foot.swinging = false
  }

  sample(rotations: SkeletonPose['rotations'] = {}, heightOffset = 0, freeTargets: FootTargets = {}) {
    const targets: FootTargets = {}, world: FootTargets = {}, contacts: CatLeg[] = []
    let extension = 0
    let pushOff = 0
    for (const [leg, foot] of this.feet) {
      if (freeTargets[leg]) {
        const target = freeTargets[leg]!
        targets[leg] = target
        world[leg] = [target[0] + this.x, target[1]]
        continue
      }
      const localX = foot.world[0] - this.x
      targets[leg] = [localX, foot.world[1]]
      world[leg] = [...foot.world]
      if (!foot.swinging) {
        contacts.push(leg)
        extension = Math.max(extension, Math.abs(localX - foot.rest[0]))
      } else if (leg.startsWith('Hind')) {
        pushOff = Math.max(pushOff, Math.sin(Math.PI * clamp(foot.progress / .38)))
      }
    }
    const strength = clamp(this.speed / 60)
    const pose: SkeletonPose = {
      position: [0, Math.max(this.height + heightOffset, extension * extension / 125) ],
      rotations: {
        Body: strength * Math.sin(this.phase * Math.PI * 4) * 1.5,
        Chest: strength * Math.sin(this.phase * Math.PI * 4 + .7) * 1.6,
        Pelvis: strength * Math.cos(this.phase * Math.PI * 4) * 1.4,
        ...rotations,
      },
    }
    return { ...solveFeet(this.setup.skeleton, pose, targets), targets, world, contacts, gait: this.gait, phase: this.phase, pushOff }
  }
}
