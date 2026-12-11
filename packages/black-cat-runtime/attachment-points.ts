import type { Behavior, Point, Value } from '../animation-core/index.ts'
import { transformPoint, type geometry } from '../svg-renderer/index.ts'
import type { AttachmentName, AttachmentPoint } from './index.ts'

export const attachmentLayers = {
  'push-contact': 'back',
  'head-top': 'front',
  ground: 'back',
} as const

const hidden: AttachmentPoint = Object.freeze({
  matrix: Object.freeze([1, 0, 0, 1, 0, 0] as const),
  visible: false,
})
const standingAt = ([x, y]: readonly [number, number]): AttachmentPoint => ({
  matrix: [1, 0, 0, 1, x, y],
  visible: true,
})

// In the bundled push/stand morph, the fourth cubic forms the outside of
// the raised paw. At t = 0.35 it is close to the rightmost point of the paw
// in the extended pose. Track that same point on the blended outline.
function clawContact(path?: Value): Point | undefined {
  if (typeof path !== 'string') return
  const cubics = path.split('C')
  if (cubics.length !== 8) return
  const start = cubics[3].trim().split(/[\s,]+/).map(Number)
  const curve = cubics[4].trim().split(/[\s,]+/).map(Number)
  if (start.length !== 6 || curve.length !== 6 || ![...start, ...curve].every(Number.isFinite)) return
  const t = 0.35
  const u = 1 - t
  const x = u ** 3 * start[4] + 3 * u ** 2 * t * curve[0] + 3 * u * t ** 2 * curve[2] + t ** 3 * curve[4]
  const y = u ** 3 * start[5] + 3 * u ** 2 * t * curve[1] + 3 * u * t ** 2 * curve[3] + t ** 3 * curve[5]
  // Contact starts once the paw is almost fully extended.
  if (x >= 184) return [x, y]
}

export function attachmentPoint(
  name: AttachmentName, parts: ReturnType<typeof geometry>, behavior: Behavior,
): AttachmentPoint {
  switch (name) {
    case 'ground': {
      const root = parts.find(part => part.id === 'Root')
      if (!root?.visible || root.alpha <= 0) return hidden
      const { anchor, offset } = behavior.project.rig
      return standingAt(transformPoint(root.matrix, [anchor[0] - offset[0], anchor[1] - offset[1]]))
    }
    case 'head-top': {
      const head = parts.find(part => part.id === 'Head')
      if (!head?.visible || head.alpha <= 0) return hidden
      const [a, b, c, d] = head.matrix
      const [x, y] = transformPoint(head.matrix, [108, 24])
      return { matrix: [a, b, c, d, x, y], visible: true }
    }
    case 'push-contact': {
      const active = behavior.active
      const clip = active?.clip?.id
      const leaving = clip === 'spin-push-stop'
      if (active ? clip !== 'spin-push-start' && !leaving : behavior.state !== 'spin-push') return hidden
      // A reversal can briefly blend in the stop clip's fully extended
      // outline. Suppress contact if the entrance was cut short.
      if (leaving && !clawContact(active?.from.FrontLegNear?.path)) return hidden
      const paw = parts.find(part => part.id === 'FrontLegNear')
      if (!paw?.visible || paw.alpha <= 0) return hidden
      const contact = clawContact(paw.path)
      return contact ? standingAt(transformPoint(paw.matrix, contact)) : hidden
    }
  }
}
