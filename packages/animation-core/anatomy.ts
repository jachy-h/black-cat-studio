import { rigPose } from './sampling.ts'
import type { SkeletonDefinition } from './skeleton.ts'
import type { SkinBinding } from './skinning.ts'
import type { Part, Point, Project, Rig } from './types.ts'

export type RegionKind = 'rigid' | 'flexible' | 'expression' | 'control'
export type Deformation = 'transform' | 'skin' | 'curve' | 'morph' | 'target'

export interface AnatomyRegion {
  id: string
  name: string
  kind: RegionKind
  parent?: string
  part?: string
  anchor?: Point
  deformation: Deformation
}

export interface AnatomyDefinition {
  version: 1
  regions: AnatomyRegion[]
}

export interface CharacterDefinition {
  version: 1
  anatomy: AnatomyDefinition
  skeleton?: SkeletonDefinition
  bindings?: SkinBinding[]
}

export interface ResolvedRegion {
  region: AnatomyRegion
  geometry?: Part
  anchor: Point
  pivot: Point
}

const limb = (
  id: string, name: string, support: string, middle: Point, distal: Point, contact: Point,
): AnatomyRegion[] => [
  { id, name, kind: 'flexible', parent: support, part: id, deformation: 'skin' },
  { id: `${id}Proximal`, name: `${name}近端`, kind: 'control', parent: id, deformation: 'target' },
  { id: `${id}Middle`, name: `${name}中间关节`, kind: 'control', parent: `${id}Proximal`, anchor: middle, deformation: 'target' },
  { id: `${id}Distal`, name: `${name}远端关节`, kind: 'control', parent: `${id}Middle`, anchor: distal, deformation: 'target' },
  { id: `${id}Paw`, name: `${name}脚掌`, kind: 'control', parent: `${id}Distal`, anchor: contact, deformation: 'target' },
]

export const blackCatCharacter: CharacterDefinition = {
  version: 1,
  anatomy: { version: 1, regions: [
    { id: 'Root', name: '根节点', kind: 'control', part: 'Root', deformation: 'target' },
    { id: 'Pelvis', name: '骨盆', kind: 'control', parent: 'Root', anchor: [56, 108], deformation: 'target' },
    { id: 'Body', name: '躯干', kind: 'flexible', parent: 'Pelvis', part: 'Body', deformation: 'skin' },
    { id: 'Chest', name: '胸部', kind: 'control', parent: 'Body', anchor: [103, 98], deformation: 'target' },
    { id: 'Neck', name: '颈部', kind: 'flexible', parent: 'Chest', anchor: [98, 83], deformation: 'skin' },
    { id: 'Head', name: '头部', kind: 'rigid', parent: 'Neck', part: 'Head', deformation: 'transform' },
    { id: 'EarLeft', name: '近耳', kind: 'flexible', parent: 'Head', part: 'EarLeft', deformation: 'skin' },
    { id: 'EarRight', name: '远耳', kind: 'flexible', parent: 'Head', part: 'EarRight', deformation: 'skin' },
    { id: 'EyeLeft', name: '近眼', kind: 'expression', parent: 'Head', part: 'EyeLeft', deformation: 'morph' },
    { id: 'EyeRight', name: '远眼', kind: 'expression', parent: 'Head', part: 'EyeRight', deformation: 'morph' },
    { id: 'PupilLeft', name: '近眼瞳孔', kind: 'expression', parent: 'EyeLeft', part: 'PupilLeft', deformation: 'transform' },
    { id: 'PupilRight', name: '远眼瞳孔', kind: 'expression', parent: 'EyeRight', part: 'PupilRight', deformation: 'transform' },
    { id: 'EyeHighlights', name: '近眼高光', kind: 'rigid', parent: 'PupilLeft', part: 'EyeHighlights', deformation: 'transform' },
    { id: 'EyeHighlightRight', name: '远眼高光', kind: 'rigid', parent: 'PupilRight', part: 'EyeHighlightRight', deformation: 'transform' },
    { id: 'EyelidLeft', name: '近眼眼皮', kind: 'expression', parent: 'EyeLeft', part: 'EyeLeft', deformation: 'morph' },
    { id: 'EyelidRight', name: '远眼眼皮', kind: 'expression', parent: 'EyeRight', part: 'EyeRight', deformation: 'morph' },
    { id: 'Nose', name: '鼻', kind: 'expression', parent: 'Head', anchor: [151, 63], deformation: 'morph' },
    { id: 'Mouth', name: '嘴', kind: 'expression', parent: 'Head', anchor: [147, 72], deformation: 'morph' },
    { id: 'Whiskers', name: '胡须', kind: 'expression', parent: 'Head', anchor: [141, 67], deformation: 'morph' },
    ...limb('FrontLegNear', '近前腿', 'Chest', [103, 122], [101, 134], [103, 142]),
    ...limb('FrontLegFar', '远前腿', 'Chest', [114, 121], [113, 133], [117, 141]),
    ...limb('HindLegNear', '近后腿', 'Pelvis', [46, 125], [51, 135], [51, 142]),
    ...limb('HindLegFar', '远后腿', 'Pelvis', [60, 126], [65, 135], [66, 140]),
    { id: 'Tail', name: '尾巴', kind: 'flexible', parent: 'Pelvis', part: 'Tail', anchor: [47, 108], deformation: 'curve' },
    { id: 'CenterOfMass', name: '重心', kind: 'control', parent: 'Body', anchor: [81, 105], deformation: 'target' },
    { id: 'Ground', name: '地面', kind: 'control', parent: 'Root', deformation: 'target' },
    { id: 'LookTarget', name: '视线目标', kind: 'control', parent: 'Head', anchor: [176, 49], deformation: 'target' },
  ] },
}

export function validateAnatomy(anatomy: AnatomyDefinition, rig: Rig) {
  if (anatomy?.version !== 1 || !Array.isArray(anatomy.regions) || !anatomy.regions.length) {
    throw new Error('身体区域定义或版本无效。')
  }
  const parts = new Set(rig.parts.map(part => part.id))
  const regions = new Map<string, AnatomyRegion>()
  for (const region of anatomy.regions) {
    if (!region || !/^[A-Z][A-Za-z0-9]*$/.test(region.id) || regions.has(region.id) ||
        typeof region.name !== 'string' || !region.name.trim() ||
        !['rigid', 'flexible', 'expression', 'control'].includes(region.kind) ||
        !['transform', 'skin', 'curve', 'morph', 'target'].includes(region.deformation) ||
        (region.part !== undefined && !parts.has(region.part)) ||
        (region.anchor !== undefined && (!Array.isArray(region.anchor) || region.anchor.length !== 2 || !region.anchor.every(Number.isFinite)))) {
      throw new Error(`身体区域无效 ${region?.id ?? ''}。`)
    }
    regions.set(region.id, region)
  }
  for (const region of anatomy.regions) {
    const visited = new Set([region.id])
    let parent = region.parent
    while (parent !== undefined) {
      const ancestor = regions.get(parent)
      if (!ancestor || visited.has(parent)) throw new Error(`身体区域层级无效 ${region.id}。`)
      visited.add(parent)
      parent = ancestor.parent
    }
  }
}

export function characterFor(project: Pick<Project, 'rig' | 'character'>): CharacterDefinition | undefined {
  if (project.character) return project.character
  if (project.rig.id !== 'black-cat') return
  const parts = new Set(project.rig.parts.map(part => part.id))
  if (blackCatCharacter.anatomy.regions.every(region => !region.part || parts.has(region.part))) return blackCatCharacter
}

export function resolveAnatomy(rig: Rig, anatomy: AnatomyDefinition): ResolvedRegion[] {
  const parts = new Map(rig.parts.map(part => [part.id, part]))
  const regions = new Map(anatomy.regions.map(region => [region.id, region]))
  const root: Point = [rig.anchor[0] - rig.offset[0], rig.anchor[1] - rig.offset[1]]
  const anchorOf = (region: AnatomyRegion): Point => {
    const part = region.part ? parts.get(region.part) : undefined
    const parent = region.parent ? regions.get(region.parent) : undefined
    return region.anchor ?? part?.pivot ?? (parent ? anchorOf(parent) : root)
  }
  return anatomy.regions.map(region => {
    const geometry = region.part ? parts.get(region.part) : undefined
    const anchor = anchorOf(region)
    return { region, geometry, anchor, pivot: geometry?.pivot ?? anchor }
  })
}

export const restPose = (rig: Rig) => rigPose(rig)
