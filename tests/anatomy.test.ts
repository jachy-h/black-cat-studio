import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { blackCatCharacter, characterFor, resolveAnatomy, restPose, validateAnatomy } from '../packages/animation-core/anatomy.ts'
import type { Rig } from '../packages/animation-core/types.ts'
import { editableSvg } from '../src/files.ts'

const rig = JSON.parse(readFileSync(new URL('../public/assets/character/rig.json', import.meta.url), 'utf8')) as Rig

test('the anatomy model resolves the bundled Rest Pose without changing the master SVG', () => {
  const { anatomy } = blackCatCharacter
  validateAnatomy(anatomy, rig)
  assert.equal(characterFor({ rig }), blackCatCharacter)
  const regions = new Map(resolveAnatomy(rig, anatomy).map(item => [item.region.id, item]))
  assert.equal(regions.get('FrontLegNear')?.region.parent, 'Chest')
  assert.equal(regions.get('FrontLegNear')?.geometry?.parent, 'Root')
  assert.equal(regions.get('FrontLegNear')?.geometry?.z, 31)
  assert.deepEqual(regions.get('FrontLegNearProximal')?.anchor, regions.get('FrontLegNear')?.pivot)
  assert.deepEqual(regions.get('FrontLegNearPaw')?.anchor, [103, 142])
  const expected = readFileSync(new URL('../public/assets/character/black-cat.svg', import.meta.url), 'utf8')
  assert.equal(editableSvg(rig, restPose(rig)) + '\n', expected)
})

test('invalid region references and cycles fail before geometry resolves', () => {
  const anatomy = structuredClone(blackCatCharacter.anatomy)
  anatomy.regions[0].parent = 'Body'
  assert.throws(() => validateAnatomy(anatomy, rig), /层级无效/)
  anatomy.regions[0].parent = undefined
  anatomy.regions[0].part = 'Missing'
  assert.throws(() => validateAnatomy(anatomy, rig), /身体区域无效/)
  assert.equal(characterFor({ rig: { ...rig, id: 'custom' } }), undefined)
})
