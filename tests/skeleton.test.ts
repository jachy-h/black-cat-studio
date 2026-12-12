import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { restPose } from '../packages/animation-core/anatomy.ts'
import { prepareCharacter } from '../packages/animation-core/character.ts'
import { solveFeet } from '../packages/animation-core/kinematics.ts'
import { applyBoneLayer, catLegs, compileSkeleton, distance, forwardKinematics, limbBones } from '../packages/animation-core/skeleton.ts'
import { compileSkin, skinPose } from '../packages/animation-core/skinning.ts'
import type { Point, Rig } from '../packages/animation-core/types.ts'

const rig = JSON.parse(readFileSync(new URL('../public/assets/character/rig.json', import.meta.url), 'utf8')) as Rig
const { skeleton, skin, definition } = prepareCharacter({ rig })!
const rest = forwardKinematics(skeleton)
const near = (value: number, expected: number, tolerance = 1e-8) =>
  assert.ok(Math.abs(value - expected) < tolerance, `${value} is not within ${tolerance} of ${expected}`)

test('bone masks preserve unselected angles and replace blends take the short arc', () => {
  const base = { Head: 170, Tail2: 15, FrontLegNearMiddle: 10 }
  const masked = applyBoneLayer(base, { rotations: { Head: -170, Tail2: 80 }, weight: .5, mode: 'replace', mask: ['Head'] })
  assert.deepEqual(masked, { ...base, Head: 180 })
  assert.deepEqual(applyBoneLayer(masked, { rotations: { Tail2: 20 }, weight: .5, mode: 'add' }), { ...masked, Tail2: 25 })
})

test('FK clamps angles, propagates parenting, and supplies exactly the original rest geometry', () => {
  assert.deepEqual(skinPose(skin, rest), restPose(rig))
  const frame = forwardKinematics(skeleton, { position: [0, 7], rotations: { Chest: 90 } })
  near(frame.get('Chest')!.rotation, definition.bones.find(bone => bone.id === 'Chest')!.rotation + 16)
  near(frame.get('HindLegNearPaw')!.pivot[1], rest.get('HindLegNearPaw')!.pivot[1] + 7)
  assert.notDeepEqual(frame.get('Head')!.pivot, rest.get('Head')!.pivot)
  assert.throws(() => compileSkeleton({ ...definition, bones: definition.bones.map(bone =>
    bone.id === 'Pelvis' ? { ...bone, parent: 'Chest' } : bone) }), /层级无效/)
})

test('two bone IK preserves length and bend while reaching and clamping paw targets', () => {
  for (const leg of catLegs) {
    const ids = limbBones(leg)
    const base = rest.get(ids.paw)!.pivot
    const target: Point = [base[0] + 6, base[1] - 9]
    const { frame, residuals } = solveFeet(skeleton, { rotations: {} }, { [leg]: target })
    near(residuals[leg]!, 0)
    for (const id of [ids.upper, ids.lower]) near(distance(frame.get(id)!.pivot, frame.get(id)!.end),
      skeleton.bones.find(bone => bone.id === id)!.length)
    assert.equal(Math.sign(frame.get(ids.lower)!.rotation), Math.sign(rest.get(ids.lower)!.rotation))
    const outside = solveFeet(skeleton, { rotations: {} }, { [leg]: [base[0], base[1] + 100] })
    assert.ok(outside.residuals[leg]! > 90)
    const half = solveFeet(skeleton, { rotations: {} }, { [leg]: target }, .5)
    assert.ok(half.residuals[leg]! > 0 && half.residuals[leg]! < distance(base, target))
  }
})

test('weighted curves and paths always deform from the original bind data', () => {
  for (const { weights } of skin.parts.values()) for (const row of weights) near(row.reduce((sum, item) => sum + item.weight, 0), 1)
  const frame = forwardKinematics(skeleton, { rotations: { Chest: 11, Tail2: 20 } })
  const first = skinPose(skin, frame)
  assert.notEqual(first.Body.path, restPose(rig).Body.path)
  assert.notDeepEqual(first.Tail.controlPoints, restPose(rig).Tail.controlPoints)
  assert.deepEqual(skinPose(skin, forwardKinematics(skeleton)), restPose(rig))
  assert.deepEqual(skinPose(skin, frame), first)
  const custom = { ...rig, parts: rig.parts.map(part => part.id === 'Body' ? { ...part, path: 'M0 0h10v10z' } : part) }
  assert.deepEqual(compileSkin(custom, skeleton).unsupported, ['Body'])
})
