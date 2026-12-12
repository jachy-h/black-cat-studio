import type { PreparedCharacter } from './character.ts'
import { GaitMotion, motionDefaults, type MotionDefinition } from './gait.ts'
import type { FootTargets } from './kinematics.ts'
import { blendPoses, clamp } from './sampling.ts'
import { applyNaturalFace, SecondaryMotion } from './secondary-motion.ts'
import { applyBoneLayer } from './skeleton.ts'
import { skinPose } from './skinning.ts'
import { Behavior } from './state-machine.ts'
import type { Point, Pose, Project } from './types.ts'

export interface BehaviorDefinition {
  id: string
  name: string
  source: 'clip' | 'procedural'
  duration?: number
  interrupt: 'immediate' | 'recovery'
  state?: string
}

export interface TransitionDefinition {
  from: 'gait' | 'behavior'
  to: 'gait' | 'behavior'
  duration: number
  when: 'idle-pose' | 'feet-settled'
}

export const naturalBehaviors = [
  { id: 'sit', name: '坐下', source: 'clip', state: 'sit', interrupt: 'immediate' },
  { id: 'lie', name: '趴下', source: 'clip', state: 'lie', interrupt: 'immediate' },
  { id: 'sleep', name: '睡觉', source: 'clip', state: 'sleep', interrupt: 'immediate' },
  { id: 'jump', name: '跳跃', source: 'clip', state: 'jump', interrupt: 'recovery' },
  { id: 'wake-stretch', name: '醒来伸展', source: 'clip', duration: 1570, interrupt: 'immediate' },
  { id: 'reach', name: '伸爪', source: 'procedural', duration: 1160, interrupt: 'recovery' },
  { id: 'groom', name: '舔毛', source: 'procedural', duration: 2440, interrupt: 'recovery' },
  { id: 'startle', name: '受惊', source: 'procedural', duration: 880, interrupt: 'recovery' },
  { id: 'observe', name: '观察', source: 'procedural', duration: 1840, interrupt: 'immediate' },
] as const satisfies readonly BehaviorDefinition[]

const gaitIn: TransitionDefinition = { from: 'behavior', to: 'gait', duration: 140, when: 'idle-pose' }
const gaitOut: TransitionDefinition = { from: 'gait', to: 'behavior', duration: 160, when: 'feet-settled' }
export type NaturalAction = (typeof naturalBehaviors)[number]['id']
type Gesture = { id: NaturalAction; time: number; duration: number }

function gesturePose(gesture: Gesture | undefined, rest: Point) {
  const rotations: Record<string, number> = {}
  const targets: FootTargets = {}
  if (!gesture) return { rotations, targets, height: 0 }
  const t = clamp(gesture.time / gesture.duration)
  const ramp = (time: number) => {
    const value = clamp(time)
    return value * value * (3 - 2 * value)
  }
  const envelope = ramp(t * 5) * ramp((1 - t) * 4)
  let height = 0
  if (gesture.id === 'observe') {
    rotations.Head = envelope * Math.sin(t * 7) * 12
    rotations.EarLeft = envelope * Math.sin(t * 8) * 6
  } else if (gesture.id === 'startle') {
    const recoil = ramp(t * 13) * ramp((1 - t) * 2.4)
    height = recoil * 6
    rotations.Head = -13 * recoil
    rotations.Pelvis = 6 * recoil
    rotations.EarLeft = -15 * recoil
    rotations.EarRight = 13 * recoil
    rotations.Tail2 = -22 * recoil
  } else {
    const groom = gesture.id === 'groom'
    const bob = groom ? Math.sin(t * Math.PI * 12) * envelope : 0
    height = envelope * (groom ? 4 : 1.5)
    rotations.Chest = envelope * (groom ? 3 : -4)
    rotations.Head = envelope * (groom ? 19 + bob * 2 : 5)
    if (groom) rotations.Neck = envelope * 10
    if (envelope > 0) targets.FrontLegNear = [
      rest[0] + envelope * (groom ? 33 : 27),
      rest[1] - envelope * (groom ? 37 + bob * 1.7 : 17),
    ]
  }
  return { rotations, targets, height }
}

export class NaturalController {
  readonly project: Project
  readonly setup: PreparedCharacter
  readonly gait: GaitMotion
  private secondary: SecondaryMotion
  private authored: Behavior
  private pending?: NaturalAction
  private gesture?: Gesture
  private captured?: { pose: Pose; time: number; duration: number }
  private waking = false
  private base: 'gait' | 'behavior' = 'gait'
  private requestedSpeed = 0
  private look?: Point

  constructor(project: Project, setup: PreparedCharacter, settings: MotionDefinition = project.motion ?? motionDefaults) {
    this.project = project
    this.setup = setup
    this.gait = new GaitMotion(setup, settings)
    this.secondary = new SecondaryMotion(settings.seed)
    this.authored = new Behavior(project)
  }

  get action() {
    return this.pending ?? this.gesture?.id ?? ((this.waking ||
      (this.base === 'behavior' && this.authored.currentClip?.id === 'stretch')) ? 'wake-stretch' : undefined)
  }
  get state() { return this.base === 'behavior' ? this.authored.state : this.gait.speed > 0 ? this.gait.gait : 'idle' }
  get weight() { return this.captured ? clamp(this.captured.time / this.captured.duration) : 1 }

  setSpeed(value: number) {
    if (!Number.isFinite(value)) return
    this.requestedSpeed = clamp(value, 0, 88)
    this.pending = undefined
    this.waking = false
    if (this.base === 'behavior' && this.authored.destination !== this.project.graph.initial) {
      this.blendFrom(this.sample().pose, gaitOut)
      this.authored.trigger(this.project.graph.initial)
    }
    if (!this.gesture && this.base === 'gait') this.gait.setSpeed(this.requestedSpeed)
  }

  setLook(target?: Point) {
    this.look = target && target.every(Number.isFinite)
      ? [target[0] - this.project.rig.offset[0], target[1] - this.project.rig.offset[1]]
      : undefined
  }

  play(id: NaturalAction) {
    const definition = naturalBehaviors.find(behavior => behavior.id === id)
    if (!definition || ('state' in definition && !this.project.graph.states.some(state => state.id === definition.state))) return false
    this.requestedSpeed = 0
    this.gait.setSpeed(0)
    if (this.gesture && naturalBehaviors.find(item => item.id === this.gesture?.id)?.interrupt === 'immediate') {
      this.blendFrom(this.sample().pose, gaitOut)
      this.gesture = undefined
    }
    this.pending = id
    if (this.base === 'behavior' || this.gait.settled) this.beginBehavior()
    return true
  }

  private blendFrom(pose: Pose, transition: TransitionDefinition) {
    this.captured = { pose, time: 0, duration: this.gait.settings.transitionMs ?? transition.duration }
  }

  private beginBehavior() {
    const definition = naturalBehaviors.find(behavior => behavior.id === this.pending)
    if (!definition || this.gesture) return
    if (definition.source === 'procedural') {
      if (this.base !== 'gait') {
        if (this.authored.destination !== this.project.graph.initial) {
          this.blendFrom(this.sample().pose, gaitOut)
          this.authored.trigger(this.project.graph.initial)
        }
        return
      }
      this.gesture = { id: definition.id, time: 0, duration: definition.duration }
    } else {
      this.blendFrom(this.sample().pose, gaitOut)
      if (this.base === 'gait') {
        this.base = 'behavior'
        this.authored = new Behavior(this.project)
      }
      this.waking = definition.id === 'wake-stretch'
      this.authored.trigger('state' in definition ? definition.state : this.project.graph.initial)
    }
    this.pending = undefined
  }

  advance(milliseconds: number) {
    this.gait.advance(milliseconds, () => {
      this.secondary.advance(this.gait.speed, this.gait.acceleration, this.look)
      if (this.captured) {
        this.captured.time += 10
        if (this.captured.time >= this.captured.duration) this.captured = undefined
      }
      if (this.base === 'behavior') {
        this.authored.advance(10)
        if (this.authored.state === this.project.graph.initial && !this.authored.transitioning) {
          if (this.waking) {
            this.authored.playAction('stretch')
            this.waking = false
          } else if (this.authored.currentClip?.category !== 'action' &&
              (this.requestedSpeed > 0 || this.pending || this.authored.time > 150)) {
            this.blendFrom(this.sample().pose, gaitIn)
            this.base = 'gait'
          }
        }
      }
      if (this.gesture) {
        this.gesture.time += 10
        if (this.gesture.time >= this.gesture.duration) this.gesture = undefined
      }
      if (this.pending && (this.base !== 'gait' || this.gait.settled)) this.beginBehavior()
      if (!this.pending && !this.gesture && !this.captured && this.base === 'gait') this.gait.setSpeed(this.requestedSpeed)
    })
  }

  sample() {
    const asleep = this.base === 'behavior' && this.authored.state === 'sleep'
    const secondary = this.secondary.sample(this.gait.speed, asleep)
    const rest = this.setup.skeleton.bind.get('FrontLegNearPaw')
    const primary = gesturePose(this.gesture, rest ? [rest[4], rest[5]] : [103, 142])
    const primaryBones = Object.keys(primary.rotations)
    const restBones = Object.keys(secondary.rotations).filter(bone => !(bone in primary.rotations))
    const secondaryLayer = applyBoneLayer({ ...primary.rotations }, {
      rotations: secondary.rotations, weight: .25, mode: 'add', mask: primaryBones,
    })
    const rotations = applyBoneLayer(secondaryLayer, {
      rotations: secondary.rotations, weight: 1, mode: 'add', mask: restBones,
    })
    const motion = this.gait.sample(rotations, secondary.breath + primary.height, primary.targets)
    let pose: Pose
    if (this.base === 'gait') {
      const face = this.gesture?.id === 'groom'
        ? { ...secondary, blink: Math.max(secondary.blink, Math.sin(Math.PI * this.gesture.time / this.gesture.duration) ** 2 * .65) }
        : secondary
      pose = applyNaturalFace(skinPose(this.setup.skin, motion.frame), face, this.gait.gait === 'gallop' ? .6 : 1)
      if (pose.Dust && this.gait.speed >= 62 && motion.pushOff > .01) {
        pose.Dust = { ...pose.Dust, visibility: true, opacity: motion.pushOff * .31 }
      }
    } else {
      const authored = this.authored.sample()
      pose = authored
      if (asleep && !this.authored.transitioning) {
        for (const [ear, angle] of [['EarLeft', secondary.rotations.EarLeft], ['EarRight', secondary.rotations.EarRight]] as const) {
          if (pose[ear]) pose[ear] = { ...pose[ear], rotation: Number(pose[ear].rotation ?? 0) + angle }
        }
      }
    }
    if (this.captured) {
      const weight = this.weight
      pose = blendPoses(this.captured.pose, pose, weight * weight * (3 - 2 * weight))
    }
    return { pose, motion, isGait: this.base === 'gait', state: this.state, action: this.action, weight: this.weight }
  }
}
