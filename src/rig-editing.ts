import { geometry } from '../packages/svg-renderer'
import { mapPath } from '../packages/animation-core/skinning'
import { inverse, matrixAngle, multiply, transformPoint, translate } from '../packages/animation-core/transforms'
import type { CharacterDefinition } from '../packages/animation-core/anatomy'
import type { PreparedCharacter } from '../packages/animation-core/character'
import type { SkeletonFrame } from '../packages/animation-core/skeleton'
import type { Point, Pose, Project } from '../packages/animation-core/types'
import { clone } from './files'

export function bakeRestPose(project: Project, setup: PreparedCharacter, frame: SkeletonFrame, pose: Pose) {
  const draft = clone(project)
  const [ox, oy] = project.rig.offset
  const unshift = translate([-ox, -oy])
  const nodes = new Map(geometry(project.rig, pose).map(node => [node.id, node]))
  for (const part of draft.rig.parts) {
    if (!nodes.has(part.id) || part.id === 'Root') continue
    const node = nodes.get(part.id)!
    const matrix = multiply(unshift, node.matrix)
    const changed = matrix.some((value, index) => Math.abs(value - [1, 0, 0, 1, 0, 0][index]) > 1e-8)
    if (part.controlPoints && node.controls) part.controlPoints = node.controls.map(([x, y]) => [x - ox, y - oy])
    else if (part.path && node.path && (changed || part.path !== node.path)) {
      const path = mapPath(node.path, point => transformPoint(matrix, point))
      if (!path) throw new Error(`静止姿态需要可变换的路径，无法应用到 ${part.id}。`)
      part.path = path
    }
    if (changed) part.pivot = [node.pivot[0] - ox, node.pivot[1] - oy]
  }
  const character = clone(setup.character)
  const regions = new Map(character.anatomy.regions.map(region => [region.id, region]))
  for (const region of character.anatomy.regions) {
    if (!region.anchor) continue
    let ancestor = regions.get(region.id)
    while (ancestor && !frame.has(ancestor.id)) ancestor = ancestor.parent ? regions.get(ancestor.parent) : undefined
    const bone = ancestor && frame.get(ancestor.id)
    if (bone) region.anchor = transformPoint(bone.skin, region.anchor)
  }
  character.skeleton = { version: 1, bones: setup.definition.bones.map(bone => {
    const sample = frame.get(bone.id)!
    return { ...bone, rotation: sample.rotation, offset: [sample.local[4], sample.local[5]] as Point }
  }) }
  draft.character = character
  return draft
}

export function removeBone(character: CharacterDefinition, setup: PreparedCharacter, id: string) {
  const removed = character.skeleton?.bones.find(bone => bone.id === id)
  if (!removed?.parent || !character.skeleton) return
  const parent = removed.parent
  const parentBind = setup.skeleton.bind.get(parent)!
  character.skeleton.bones = character.skeleton.bones.filter(bone => bone.id !== id)
  for (const bone of character.skeleton.bones) {
    if (bone.parent !== id) continue
    const matrix = multiply(inverse(parentBind), setup.skeleton.bind.get(bone.id)!)
    bone.parent = parent
    bone.offset = [matrix[4], matrix[5]]
    bone.rotation = matrixAngle(matrix)
  }
  character.bindings = character.bindings?.flatMap(binding => {
    if (!binding.bones.includes(id)) return [binding]
    const bones = binding.bones.filter(bone => bone !== id)
    if (!bones.length) return []
    const weights = binding.weights?.map(row => row.filter(item => item.bone !== id))
    return [{ ...binding, bones, weights: weights?.every(row => row.some(item => item.weight > 0)) ? weights : undefined }]
  })
}
