import { readFileSync, writeFileSync } from 'node:fs'
import { rigPose } from '../packages/animation-core/sampling.ts'
import { editableSvg } from '../src/files.ts'
import type { Rig } from '../packages/animation-core/types.ts'

const rig = JSON.parse(readFileSync(new URL('../public/assets/character/rig.json', import.meta.url), 'utf8')) as Rig
writeFileSync(new URL('../public/assets/character/black-cat.svg', import.meta.url), editableSvg(rig, rigPose(rig)) + '\n')
