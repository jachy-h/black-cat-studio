import { restPose } from './anatomy.ts'
import { clamp } from './sampling.ts'
import { catLegs, limbBones, type CatLeg, type Skeleton, type SkeletonFrame } from './skeleton.ts'
import { inverse, matrixAngle, multiply, transformPoint, type Matrix } from './transforms.ts'
import type { Point, Pose, Rig } from './types.ts'

export interface BoneWeight { bone: string; weight: number }

export interface SkinBinding {
  part: string
  bones: string[]
  weights?: BoneWeight[][]
}

interface Shape {
  points: Point[]
  path?: string
  commands?: { verb: string; count: number }[]
  controlPoints?: Point[]
}

export interface Skin {
  rig: Rig
  parts: Map<string, { shape: Shape; weights: BoneWeight[][] }>
  rigid: Map<string, string>
  unsupported: string[]
  chestJoin?: number
}

const pointCounts: Record<string, number> = { M: 1, L: 1, C: 3, Q: 2, Z: 0 }

export function pathShape(path: string): Shape | undefined {
  const tokens = path.match(/[MLCQZ]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi) ?? []
  if (!path || path.replace(/[ ,\s]/g, '') !== tokens.join('') || tokens[0] !== 'M') return
  const points: Point[] = []
  const commands: NonNullable<Shape['commands']> = []
  for (let i = 0; i < tokens.length;) {
    const verb = tokens[i++]
    const count = pointCounts[verb]
    if (count === undefined) return
    commands.push({ verb, count })
    for (let n = 0; n < count; n++) {
      const x = Number(tokens[i++]), y = Number(tokens[i++])
      if (!Number.isFinite(x) || !Number.isFinite(y)) return
      points.push([x, y])
    }
  }
  return { points, commands, path }
}

function writePath(commands: NonNullable<Shape['commands']>, points: Point[]) {
  let index = 0
  const serialize = (point: Point) => point.map(value => Number(value.toFixed(4))).join(' ')
  return commands.map(({ verb, count }) => {
    const values = points.slice(index, index + count).map(serialize)
    index += count
    return [verb, ...values].join(' ')
  }).join(' ')
}

export function mapPath(path: string, transform: (point: Point) => Point) {
  const shape = pathShape(path)
  return shape && writePath(shape.commands!, shape.points.map(transform))
}

const distanceToBone = (point: Point, matrix: Matrix, length: number) => {
  const [x, y] = transformPoint(inverse(matrix), point)
  return Math.hypot(y, x - Math.max(0, Math.min(x, length)))
}

export function normalizeWeights(weights: BoneWeight[]): BoneWeight[] {
  const total = weights.reduce((sum, entry) => sum + entry.weight, 0)
  if (!(total > 0) || !Number.isFinite(total)) throw new Error('蒙皮权重须包含有效影响。')
  return weights.filter(entry => entry.weight > 0).map(entry => ({ ...entry, weight: entry.weight / total }))
}

export function weightsAt(skeleton: Skeleton, bones: string[], point: Point) {
  const weights = bones.map(id => {
    const bone = skeleton.bones.find(bone => bone.id === id)!
    const distance = distanceToBone(point, skeleton.bind.get(id)!, bone.length)
    return { bone: id, weight: 1 / (distance + 6) ** 3 }
  })
  return normalizeWeights(weights)
}

export const catSkinBindings = (): SkinBinding[] => [
  { part: 'Body', bones: ['Pelvis', 'Body', 'Chest', 'Neck'] },
  { part: 'EarLeft', bones: ['Head', 'EarLeft'] },
  { part: 'EarRight', bones: ['Head', 'EarRight'] },
  { part: 'Tail', bones: ['Tail1', 'Tail2', 'Tail3'], weights: [
    [{ bone: 'Tail1', weight: 1 }], [{ bone: 'Tail1', weight: .75 }, { bone: 'Tail2', weight: .25 }],
    [{ bone: 'Tail2', weight: .35 }, { bone: 'Tail3', weight: .65 }], [{ bone: 'Tail3', weight: 1 }],
  ] },
  ...catLegs.map(leg => ({ part: leg, bones: Object.values(limbBones(leg)) })),
]

function defaultWeights(skeleton: Skeleton, binding: SkinBinding, point: Point) {
  const weights = weightsAt(skeleton, binding.bones, point)
  if (!catLegs.includes(binding.part as CatLeg)) return weights
  const { paw } = limbBones(binding.part as CatLeg)
  const bind = skeleton.bind.get(paw)
  if (!bind || !binding.bones.includes(paw)) return weights
  const amount = clamp((point[1] - bind[5] + 10) / 7.5)
  const lock = amount * amount * (3 - 2 * amount)
  return weights.map(item => ({ ...item, weight: item.weight * (1 - lock) + (item.bone === paw ? lock : 0) }))
}

const forelegs = ['FrontLegFar', 'FrontLegNear'] as const

function hasCubicOutline(shape?: Shape) {
  if (!shape?.commands || shape.commands.length < 3 ||
      shape.commands[0].verb !== 'M' || shape.commands.at(-1)?.verb !== 'Z') return false
  const first = shape.points[0], last = shape.points.at(-1)!
  return first[0] === last[0] && first[1] === last[1] &&
    shape.commands.slice(1, -1).every(command => command.verb === 'C')
}

export function compileSkin(rig: Rig, skeleton: Skeleton, overrides: SkinBinding[] = []): Skin {
  const defaults = catSkinBindings().filter(binding => binding.bones.every(id => skeleton.bind.has(id)))
  const bindings = new Map(defaults.map(binding => [binding.part, binding]))
  const ids = new Set<string>()
  for (const binding of overrides) {
    if (!binding || typeof binding.part !== 'string' || ids.has(binding.part) || !rig.parts.some(p => p.id === binding.part) ||
        !Array.isArray(binding.bones) || !binding.bones.length || new Set(binding.bones).size !== binding.bones.length ||
        binding.bones.some(id => !skeleton.bind.has(id))) {
      throw new Error(`蒙皮绑定无效 ${binding?.part ?? ''}。`)
    }
    ids.add(binding.part)
    bindings.set(binding.part, binding)
  }
  const parts: Skin['parts'] = new Map(), rigid: Skin['rigid'] = new Map(), unsupported: string[] = []
  for (const part of rig.parts) {
    const binding = bindings.get(part.id)
    if (!binding) {
      if (skeleton.bind.has(part.id) && part.id !== 'Root') rigid.set(part.id, part.id)
      continue
    }
    if (binding.bones.length === 1 && binding.weights === undefined) {
      rigid.set(part.id, binding.bones[0])
      continue
    }
    const shape = part.controlPoints ? { points: part.controlPoints, controlPoints: part.controlPoints } : pathShape(part.path ?? '')
    if (!shape) {
      unsupported.push(part.id)
      continue
    }
    if (binding.weights && (!Array.isArray(binding.weights) || binding.weights.length !== shape.points.length ||
        binding.weights.some(row => !Array.isArray(row) || row.some(item => !item || !binding.bones.includes(item.bone) ||
          !Number.isFinite(item.weight) || item.weight < 0)))) {
      throw new Error(`路径的蒙皮权重无效 ${part.id}。`)
    }
    const weights = binding.weights ? binding.weights.map(normalizeWeights)
      : shape.points.map(point => defaultWeights(skeleton, binding, point))
    parts.set(part.id, { shape, weights })
  }
  const body = parts.get('Body')?.shape
  // The bundled chest endpoint marks the transition from the front edge to the belly.
  const chestJoin = rig.id === 'black-cat' && hasCubicOutline(body) &&
    forelegs.every(leg => hasCubicOutline(parts.get(leg)?.shape))
    ? body!.points.findIndex(([x, y], i) => i >= 3 && i < body!.points.length - 1 && i % 3 === 0 && x === 123 && y === 112)
    : -1
  return { rig, parts, rigid, unsupported, chestJoin: chestJoin >= 0 ? chestJoin : undefined }
}

export function deformPoint(point: Point, weights: BoneWeight[], frame: SkeletonFrame): Point {
  const output: Point = [0, 0]
  for (const { bone, weight } of weights) {
    const [x, y] = transformPoint(frame.get(bone)!.skin, point)
    output[0] += weight * x
    output[1] += weight * y
  }
  return output
}

const identity: Matrix = [1, 0, 0, 1, 0, 0]
const unchanged = (matrix: Matrix) => matrix.every((value, i) => Math.abs(value - identity[i]) < 1e-9)

function rightEdgeAt(points: Point[], y: number) {
  let right = -Infinity
  for (let i = 0; i + 3 < points.length; i += 3) {
    const [start, first, second, end] = points.slice(i, i + 4)
    if (y < Math.min(start[1], first[1], second[1], end[1]) || y > Math.max(start[1], first[1], second[1], end[1])) continue
    let [lastX, lastY] = start
    for (let step = 1; step <= 16; step++) {
      const t = step / 16, u = 1 - t
      const a = u ** 3, b = 3 * u * u * t, c = 3 * u * t * t, d = t ** 3
      const nextX = a * start[0] + b * first[0] + c * second[0] + d * end[0]
      const nextY = a * start[1] + b * first[1] + c * second[1] + d * end[1]
      if ((lastY <= y && nextY > y) || (lastY > y && nextY <= y)) {
        right = Math.max(right, lastX + (nextX - lastX) * (y - lastY) / (nextY - lastY))
      }
      lastX = nextX
      lastY = nextY
    }
  }
  return right
}

function tuckChest(skin: Skin, pose: Pose, deformed: Map<string, Point[]>) {
  const join = skin.chestJoin
  if (join === undefined || !forelegs.some(leg => deformed.has(leg))) return
  const body = skin.parts.get('Body')!.shape
  const points = deformed.get('Body') ?? body.points
  const [x, y] = points[join]
  const edge = Math.max(...forelegs.map(leg => rightEdgeAt(deformed.get(leg) ?? skin.parts.get(leg)!.shape.points, y)))
  if (!Number.isFinite(edge)) return
  const pull = clamp(x - edge + .65, 0, 14)
  if (pull === 0) return
  // Taper back into the neck and belly, with a small overlap at the visible leg.
  const offsets = [0.12, .88, 1, .28]
  const corrected = [...points]
  for (const [i, weight] of offsets.entries()) {
    const index = join + i - 2
    const [px, py] = points[index]
    corrected[index] = [px - pull * weight, py]
  }
  pose.Body.path = writePath(body.commands!, corrected)
}

export function skinPose(skin: Skin, frame: SkeletonFrame): Pose {
  const pose = restPose(skin.rig)
  const matrices = new Map<string, Matrix>()
  const rigParts = new Map(skin.rig.parts.map(part => [part.id, part]))
  const deformed = skin.chestJoin === undefined ? undefined : new Map<string, Point[]>()
  const matrixFor = (id?: string): Matrix => {
    if (!id) return identity
    const known = matrices.get(id)
    if (known) return known
    const matched = skin.rigid.get(id)
    const matrix = skin.parts.has(id) ? identity : matched ? frame.get(matched)!.skin : matrixFor(rigParts.get(id)?.parent)
    matrices.set(id, matrix)
    return matrix
  }
  for (const part of skin.rig.parts) {
    const posePart = pose[part.id]
    const parent = matrixFor(part.parent)
    const local = multiply(inverse(parent), matrixFor(part.id))
    if (!unchanged(local)) {
      const pivot = part.pivot
      const moved = transformPoint(local, pivot)
      posePart.position = [moved[0] - pivot[0], moved[1] - pivot[1]]
      posePart.rotation = matrixAngle(local)
    }
    const entry = skin.parts.get(part.id)
    if (!entry || entry.weights.every(row => row.every(({ bone }) => unchanged(frame.get(bone)!.skin)))) continue
    const points = entry.shape.points.map((point, i) => deformPoint(point, entry.weights[i], frame))
    if (deformed && (part.id === 'Body' || part.id === 'FrontLegFar' || part.id === 'FrontLegNear')) {
      deformed.set(part.id, points)
    }
    if (entry.shape.controlPoints) posePart.controlPoints = points
    else posePart.path = writePath(entry.shape.commands!, points)
  }
  if (deformed) tuckChest(skin, pose, deformed)
  return pose
}
