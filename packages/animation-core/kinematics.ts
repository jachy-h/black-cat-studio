import { clamp } from './sampling.ts'
import { angleDelta, direction, distance, forwardKinematics, limbBones, type CatLeg, type Skeleton, type SkeletonFrame, type SkeletonPose } from './skeleton.ts'
import { inverse, matrixAngle, transformPoint } from './transforms.ts'
import type { Point } from './types.ts'

export interface TwoBoneSolution {
  upper: number
  lower: number
  reachable: boolean
}

export function twoBoneIK(
  target: Point, upperLength: number, lowerLength: number, bend: -1 | 1,
  upperRange: Point, lowerRange: Point, fallbackAngle = 0,
): TwoBoneSolution {
  const radius = distance([0, 0], target)
  const cosine = (radius ** 2 - upperLength ** 2 - lowerLength ** 2) / (2 * upperLength * lowerLength)
  const elbow = bend * Math.acos(clamp(cosine, -1, 1)) * 180 / Math.PI
  const lower = clamp(elbow, ...lowerRange)
  const angle = lower * Math.PI / 180
  const offset = Math.atan2(lowerLength * Math.sin(angle), upperLength + lowerLength * Math.cos(angle)) * 180 / Math.PI
  const ray = radius > 1e-8 ? direction([0, 0], target) : fallbackAngle
  const center = (upperRange[0] + upperRange[1]) / 2
  const desiredUpper = center + angleDelta(ray - offset - center)
  const upper = clamp(desiredUpper, ...upperRange)
  return { upper, lower, reachable: Math.abs(cosine) <= 1 && lower === elbow && upper === desiredUpper }
}

export type FootTargets = Partial<Record<CatLeg, Point>>

export function solveFeet(
  skeleton: Skeleton, pose: SkeletonPose, targets: FootTargets, mix = 1, footAngle = 0,
): { pose: SkeletonPose; frame: SkeletonFrame; residuals: Partial<Record<CatLeg, number>> } {
  const seed = forwardKinematics(skeleton, pose)
  const rotations = { ...pose.rotations }
  const goal = clamp(mix)
  for (const [leg, target] of Object.entries(targets) as [CatLeg, Point][]) {
    if (!target?.every(Number.isFinite)) continue
    const ids = limbBones(leg)
    const upper = skeleton.bones.find(bone => bone.id === ids.upper)
    const lower = skeleton.bones.find(bone => bone.id === ids.lower)
    const foot = skeleton.bones.find(bone => bone.id === ids.paw)
    if (!upper?.parent || !lower || !foot || lower.parent !== upper.id || foot.parent !== lower.id) continue
    const upperLength = distance([0, 0], lower.offset), lowerLength = distance([0, 0], foot.offset)
    if (upperLength < 1e-6 || lowerLength < 1e-6) continue
    const parent = seed.get(upper.parent)!.world
    const local = transformPoint(inverse(parent), target)
    const relative: Point = [local[0] - upper.offset[0], local[1] - upper.offset[1]]
    const upperAxis = direction([0, 0], lower.offset), lowerAxis = direction([0, 0], foot.offset)
    const upperRest = angleDelta(upper.rotation + upperAxis)
    const lowerRest = angleDelta(lower.rotation + lowerAxis - upperAxis)
    const limit = (angle: number, bounds: Point): Point => [angle + bounds[0], angle + bounds[1]]
    const fallback = upperRest + (rotations[upper.id] ?? 0)
    const solution = twoBoneIK(relative, upperLength, lowerLength, lowerRest < 0 ? -1 : 1,
      limit(upperRest, upper.limits), limit(lowerRest, lower.limits), fallback)
    const footDelta = angleDelta(footAngle - matrixAngle(parent) - solution.upper - solution.lower + lowerAxis - foot.rotation)
    for (const [bone, desired] of [[upper, solution.upper - upperRest], [lower, solution.lower - lowerRest], [foot, footDelta]] as const) {
      const current = seed.get(bone.id)!.rotation - bone.rotation
      rotations[bone.id] = current + (clamp(desired, ...bone.limits) - current) * goal
    }
  }
  const output = { ...pose, rotations }
  const frame = forwardKinematics(skeleton, output)
  const residuals: Partial<Record<CatLeg, number>> = {}
  for (const [leg, target] of Object.entries(targets) as [CatLeg, Point][]) {
    const paw = frame.get(limbBones(leg).paw)
    if (paw && target?.every(Number.isFinite)) residuals[leg] = distance(paw.pivot, target)
  }
  return { pose: output, frame, residuals }
}

export function aboveGround(target: Point, height: number): Point {
  return [target[0], Math.min(target[1], height)]
}

export const bodyHeight = (offset: number): number => clamp(offset, -16, 18)
