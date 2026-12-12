import type { CharacterDefinition } from './anatomy.ts'
import type { MotionDefinition } from './gait.ts'

export type Point = [number, number]
export type Ease = 'linear' | 'in' | 'out' | 'inOut' | 'step'
export type Blend = 'replace' | 'add'
export type Channel = 'position' | 'rotation' | 'scale' | 'opacity' | 'visibility' | 'path' | 'controlPoints' | 'pivot' | 'z'
export type Value = number | boolean | string | Point | Point[]
export interface Part {
  id: string
  parent?: string
  pivot: Point
  z: number
  path?: string
  fill?: string
  stroke?: string
  strokeWidth?: number
  clip?: string
  visibility?: boolean
  controlPoints?: Point[]
}
export interface Rig {
  id: string
  width: number
  height: number
  anchor: Point
  offset: Point
  parts: Part[]
}
export type Patch = Partial<Record<Channel, Value>>
export type Pose = Record<string, Patch>
export interface PoseAsset { id: string; name: string; parts: Pose }
export interface Key { time: number; value: Value; ease: Ease }
export interface Track { part: string; channel: Channel; keys: Key[]; blend?: Blend }
export type Category = 'loop' | 'action' | 'transition' | 'expression' | 'local' | 'effect'
export interface Clip {
  id: string
  name: string
  category: Category
  duration: number
  loop: boolean
  startPose: string
  endPose: string
  layer: 1 | 2 | 3 | 4
  blend: Blend
  weight: number
  priority: number
  interrupt: 'immediate' | 'safe' | 'locked'
  interruptAt: number[]
  events: { time: number; name: string }[]
  tracks: Track[]
}
export interface State { id: string; name: string; pose: string; clip?: string; layers?: string[] }
export interface Edge { from: string; to: string; clip?: string; blend: number; condition?: string }
export interface Graph { initial: string; states: State[]; edges: Edge[] }
export interface Project { version: 1; rig: Rig; poses: PoseAsset[]; clips: Clip[]; graph: Graph; reference?: string; character?: CharacterDefinition; motion?: MotionDefinition }
