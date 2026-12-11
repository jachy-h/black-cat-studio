import { clamp } from './sampling.ts'
import type { Behavior } from './state-machine.ts'
import { localTransform, multiply, transformPoint, translate, type Matrix } from './transforms.ts'
import type { Point, Pose, Rig } from './types.ts'

export const pointerTrackingDefaults = { eyes: 1, head: 0.5, scope: 'element' } as const

export interface PointerTrackingFrame {
  head: Point
  rotation: number
  left: Point
  right: Point
}

const rest: PointerTrackingFrame = { head: [0, 0], rotation: 0, left: [0, 0], right: [0, 0] }
function trackingWeights(behavior: Behavior) {
  const weights = { Head: behavior.state === 'lie' ? 0.35 : 1, PupilLeft: 1, PupilRight: 1 }
  for (const { clip, weight = 1 } of behavior.actionLayers) {
    const remaining = 1 - clamp(clip.weight * weight)
    for (const part of ['Head', 'PupilLeft', 'PupilRight'] as const) {
      const controlsPart = clip.tracks.some(track => track.part === part && track.keys.length &&
        (track.channel === 'position' || (part === 'Head' && track.channel === 'rotation')))
      if (controlsPart) weights[part] *= remaining
    }
  }
  return weights
}

function faceTargets(rig: Rig, pose: Pose, point: Point, behavior: Behavior, strength: { eyes: number; head: number }): PointerTrackingFrame {
  if (!pose.Head || !pose.EyeLeft || !pose.EyeRight || !pose.PupilLeft || !pose.PupilRight) return rest
  const matrices = new Map<string, Matrix>()
  const offset = translate(rig.offset)
  function world(id: string): Matrix {
    const cached = matrices.get(id)
    if (cached) return cached
    const part = rig.parts.find(part => part.id === id)
    const parent = part?.parent ? world(part.parent) : offset
    const matrix = multiply(parent, localTransform(pose[id]))
    matrices.set(id, matrix)
    return matrix
  }
  const leftEye = world('EyeLeft'), rightEye = world('EyeRight')
  const leftCenter = transformPoint(leftEye, pose.EyeLeft.pivot as Point)
  const rightCenter = transformPoint(rightEye, pose.EyeRight.pivot as Point)
  const look: Point = [point[0] - (leftCenter[0] + rightCenter[0]) / 2, point[1] - (leftCenter[1] + rightCenter[1]) / 2]
  const distance = Math.hypot(...look)
  if (distance <= 4) return rest
  const reach = clamp((distance - 4) / 86)
  const directionIn = ([a, b, c, d]: Matrix): Point => {
    // Project onto local axes without amplifying movement when a blink compresses an eye.
    const x = (look[0] * a + look[1] * b) / (Math.hypot(a, b) || 1)
    const y = (look[0] * c + look[1] * d) / (Math.hypot(c, d) || 1)
    const scale = reach / Math.max(distance, Math.hypot(x, y))
    return [x * scale, y * scale]
  }
  const parent = rig.parts.find(part => part.id === 'Head')?.parent
  const [headX, headY] = directionIn(parent ? world(parent) : offset)
  const [leftX, leftY] = directionIn(leftEye)
  const [rightX, rightY] = directionIn(rightEye)
  const { Head: headWeight, PupilLeft: leftWeight, PupilRight: rightWeight } = trackingWeights(behavior)
  return {
    head: [headX * 2 * strength.head * headWeight, headY * 1.5 * strength.head * headWeight],
    rotation: headY * 3 * strength.head * headWeight,
    left: [leftX * (leftX < 0 ? 4 : 1) * strength.eyes * leftWeight, leftY * 1.5 * strength.eyes * leftWeight],
    right: [rightX * (rightX < 0 ? 2.5 : 0.6) * strength.eyes * rightWeight, rightY * strength.eyes * rightWeight],
  }
}

export function advancePointerTracking(
  previous: PointerTrackingFrame = rest, behavior: Behavior, pose: Pose, point: Point | undefined,
  strength: { eyes: number; head: number }, milliseconds: number,
): PointerTrackingFrame {
  if (milliseconds === 0) return previous
  const canTrack = !behavior.transitioning && ['idle', 'sit', 'lie'].includes(behavior.state)
  const target = point && canTrack && (strength.eyes || strength.head)
    ? faceTargets(behavior.project.rig, pose, point, behavior, strength) : rest
  if (target === rest && previous === rest) return rest
  const approach = (value: number, goal: number, time: number) => {
    const next = goal + (value - goal) * Math.exp(-milliseconds / time)
    return goal === 0 && Math.abs(next) < 0.0001 ? 0 : next
  }
  const move = (from: Point, to: Point, time: number): Point => [
    approach(from[0], to[0], time), approach(from[1], to[1], time),
  ]
  const frame = {
    head: move(previous.head, target.head, 160),
    rotation: approach(previous.rotation, target.rotation, 160),
    left: move(previous.left, target.left, 65),
    right: move(previous.right, target.right, 65),
  }
  return [...frame.head, frame.rotation, ...frame.left, ...frame.right].some(Boolean) ? frame : rest
}

export function applyPointerTracking(pose: Pose, frame: PointerTrackingFrame = rest): Pose {
  if (frame === rest) return pose
  const result = { ...pose }
  const shift = (part: string, [dx, dy]: Point) => {
    const patch = pose[part]
    if (!patch || (!dx && !dy)) return
    const [x, y] = patch.position as Point
    result[part] = { ...patch, position: [x + dx, y + dy] }
  }
  shift('Head', frame.head)
  if (frame.rotation && pose.Head) {
    result.Head = { ...result.Head, rotation: Number(pose.Head.rotation) + frame.rotation }
  }
  shift('PupilLeft', frame.left)
  shift('PupilRight', frame.right)
  return result
}
