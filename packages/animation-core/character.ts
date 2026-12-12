import { characterFor } from './anatomy.ts'
import { catSkeleton, compileSkeleton } from './skeleton.ts'
import { compileSkin } from './skinning.ts'
import type { Project } from './types.ts'

export function prepareCharacter(project: Pick<Project, 'rig' | 'character'>) {
  const character = characterFor(project)
  if (!character) return
  const definition = character.skeleton ?? catSkeleton(project.rig, character.anatomy)
  if (!definition) return
  const skeleton = compileSkeleton(definition)
  const skin = compileSkin(project.rig, skeleton, character.bindings)
  return { character, definition, skeleton, skin }
}

export type PreparedCharacter = NonNullable<ReturnType<typeof prepareCharacter>>
