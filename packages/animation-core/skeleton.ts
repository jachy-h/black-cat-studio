import { resolveAnatomy, type AnatomyDefinition } from './anatomy.ts'
import { clamp } from './sampling.ts'
import { inverse, matrixAngle, multiply, rotate, transformPoint, translate, type Matrix } from './transforms.ts'
import type { Point, Rig } from './types.ts'

export interface BoneDefinition {
  id: string
  parent?: string
  offset: Point
  rotation: number
  length: number
  limits: Point
  debug?: boolean
}

export interface SkeletonDefinition {
  version: 1
  bones: BoneDefinition[]
}

export interface SkeletonPose {
  position?: Point
  rotations: Record<string, number>
}

export interface BoneLayer {
  rotations: SkeletonPose['rotations']
  weight: number
  mode: 'add' | 'replace'
  mask?: readonly string[]
}

export function applyBoneLayer(base: SkeletonPose['rotations'], layer: BoneLayer) {
  const rotations = { ...base }
  const weight = clamp(layer.weight)
  for (const [bone, value] of Object.entries(layer.rotations)) {
    if (!Number.isFinite(value) || (layer.mask && !layer.mask.includes(bone))) continue
    const current = rotations[bone] ?? 0
    rotations[bone] = current + weight * (layer.mode === 'add' ? value : angleDelta(value - current))
  }
  return rotations
}

export interface BoneFrame {
  local: Matrix
  world: Matrix
  skin: Matrix
  pivot: Point
  end: Point
  rotation: number
}

export type SkeletonFrame = ReadonlyMap<string, BoneFrame>

export interface Skeleton {
  bones: readonly BoneDefinition[]
  bind: ReadonlyMap<string, Matrix>
  inverseBind: ReadonlyMap<string, Matrix>
}

export const catLegs = ['FrontLegNear', 'FrontLegFar', 'HindLegNear', 'HindLegFar'] as const
export type CatLeg = (typeof catLegs)[number]
export const limbBones = (leg: CatLeg) => ({
  upper: `${leg}Proximal`,
  lower: `${leg}Middle`,
  paw: `${leg}Paw`,
})

export const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1])
export const direction = (a: Point, b: Point) => Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI
export const angleDelta = (degrees: number) => (((degrees + 180) % 360 + 360) % 360) - 180

const boneMatrix = (offset: Point, angle: number) => multiply(translate(offset), rotate(angle))
const origin: Point = [0, 0]

export function compileSkeleton(definition: SkeletonDefinition): Skeleton {
  if (definition?.version !== 1 || !Array.isArray(definition.bones) || !definition.bones.length) {
    throw new Error('骨架定义或版本无效。')
  }
  const byId = new Map<string, BoneDefinition>()
  for (const bone of definition.bones) {
    if (!bone || typeof bone.id !== 'string' || !/^[A-Z][A-Za-z0-9]*$/.test(bone.id) || byId.has(bone.id) ||
        !Array.isArray(bone.offset) || bone.offset.length !== 2 || !bone.offset.every(Number.isFinite) ||
        !Number.isFinite(bone.rotation) || !Number.isFinite(bone.length) || bone.length < 0 ||
        !Array.isArray(bone.limits) || bone.limits.length !== 2 || !bone.limits.every(Number.isFinite) ||
        bone.limits[0] > 0 || bone.limits[1] < 0 || (bone.debug !== undefined && typeof bone.debug !== 'boolean')) {
      throw new Error(`骨骼参数无效 ${bone?.id ?? ''}。`)
    }
    byId.set(bone.id, bone)
  }
  if (definition.bones.filter(bone => bone.parent === undefined).length !== 1) throw new Error('骨架须有一个根骨骼。')
  const bones: BoneDefinition[] = []
  const bind = new Map<string, Matrix>()
  const inverseBind = new Map<string, Matrix>()
  const visiting = new Set<string>()
  const world = (id: string): Matrix => {
    const existing = bind.get(id)
    if (existing) return existing
    const bone = byId.get(id)
    if (!bone || visiting.has(id)) throw new Error(`骨骼层级无效 ${id}。`)
    visiting.add(id)
    const local = boneMatrix(bone.offset, bone.rotation)
    const matrix = bone.parent === undefined ? local : multiply(world(bone.parent), local)
    visiting.delete(id)
    bones.push(bone)
    bind.set(id, matrix)
    inverseBind.set(id, inverse(matrix))
    return matrix
  }
  for (const bone of definition.bones) world(bone.id)
  return { bones, bind, inverseBind }
}

export function forwardKinematics(skeleton: Skeleton, pose: SkeletonPose = { rotations: {} }): SkeletonFrame {
  const frame = new Map<string, BoneFrame>()
  for (const bone of skeleton.bones) {
    const offset = bone.parent === undefined && pose.position
      ? [bone.offset[0] + pose.position[0], bone.offset[1] + pose.position[1]] as Point
      : bone.offset
    const delta = pose.rotations[bone.id] ?? 0
    const rotation = bone.rotation + clamp(Number.isFinite(delta) ? delta : 0, ...bone.limits)
    const local = boneMatrix(offset, rotation)
    const world = bone.parent === undefined ? local : multiply(frame.get(bone.parent)!.world, local)
    frame.set(bone.id, {
      local, world, rotation,
      skin: multiply(world, skeleton.inverseBind.get(bone.id)!),
      pivot: transformPoint(world, origin),
      end: transformPoint(world, [bone.length, 0]),
    })
  }
  return frame
}

function cubic(points: Point[], t: number): Point {
  const u = 1 - t
  const factors = [u ** 3, 3 * t * u * u, 3 * t * t * u, t ** 3]
  return [
    points.reduce((sum, p, i) => sum + p[0] * factors[i], 0),
    points.reduce((sum, p, i) => sum + p[1] * factors[i], 0),
  ]
}

export function catSkeleton(rig: Rig, anatomy: AnatomyDefinition): SkeletonDefinition | undefined {
  const regions = new Map(resolveAnatomy(rig, anatomy).map(item => [item.region.id, item]))
  const location = (id: string) => regions.get(id)?.anchor
  const required = ['Root', 'Pelvis', 'Body', 'Chest', 'Neck', 'Head', 'EarLeft', 'EarRight', 'Tail',
    ...catLegs.flatMap(leg => Object.values(limbBones(leg)))]
  const tail = regions.get('Tail')?.geometry?.controlPoints
  if (required.some(id => !location(id)) || tail?.length !== 4) return
  const bones: BoneDefinition[] = []
  const world = new Map<string, Matrix>()
  const add = (id: string, start: Point, end: Point, limits: Point, parent?: string) => {
    const parentWorld = parent ? world.get(parent)! : undefined
    const angle = direction(start, end)
    bones.push({
      id, parent, limits, length: distance(start, end),
      offset: parentWorld ? transformPoint(inverse(parentWorld), start) : start,
      rotation: parentWorld ? angleDelta(angle - matrixAngle(parentWorld)) : angle,
    })
    world.set(id, boneMatrix(start, angle))
  }
  add('Root', location('Root')!, [location('Root')![0] + 1, location('Root')![1]], [-30, 30])
  add('Pelvis', location('Pelvis')!, location('Body')!, [-20, 20], 'Root')
  add('Body', location('Body')!, location('Chest')!, [-18, 18], 'Pelvis')
  add('Chest', location('Chest')!, location('Neck')!, [-16, 16], 'Body')
  add('Neck', location('Neck')!, location('Head')!, [-20, 20], 'Chest')
  add('Head', location('Head')!, [122, 53], [-22, 22], 'Neck')
  add('EarLeft', location('EarLeft')!, [88, 11], [-19, 19], 'Head')
  add('EarRight', location('EarRight')!, [123, 8], [-19, 19], 'Head')
  for (const leg of catLegs) {
    const { upper, lower, paw } = limbBones(leg)
    const p = location(upper)!, q = location(lower)!, r = location(paw)!
    const bend = angleDelta(direction(q, r) - direction(p, q))
    const limits: Point = bend < 0 ? [-120 - bend, -4 - bend] : [4 - bend, 120 - bend]
    add(upper, p, q, [leg === 'FrontLegNear' ? -128 : -100, 100], leg.startsWith('Front') ? 'Chest' : 'Pelvis')
    add(lower, q, r, [Math.min(0, limits[0]), Math.max(0, limits[1])], upper)
    add(paw, r, [r[0] + 6, r[1]], [-105, 105], lower)
  }
  const points = [0, 1/3, 2/3, 1].map(t => cubic(tail, t))
  for (let i = 0; i < 3; i++) add(`Tail${i + 1}`, points[i], points[i + 1], [-32, 32], i === 0 ? 'Pelvis' : `Tail${i}`)
  return { version: 1, bones }
}
