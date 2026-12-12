<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { prepareCharacter } from '../../packages/animation-core/character'
import { aboveGround, bodyHeight, solveFeet, type FootTargets } from '../../packages/animation-core/kinematics'
import { clamp } from '../../packages/animation-core/sampling'
import { applyNaturalFace } from '../../packages/animation-core/secondary-motion'
import { angleDelta, catLegs, direction, forwardKinematics, limbBones, type BoneDefinition, type CatLeg, type SkeletonPose } from '../../packages/animation-core/skeleton'
import { skinPose } from '../../packages/animation-core/skinning'
import type { Point, Project } from '../../packages/animation-core/types'
import { clone, validate } from '../files'
import { bakeRestPose } from '../rig-editing'
import Icon from './Icon.vue'
import RigDefinitionEditor from './RigDefinitionEditor.vue'
import Stage from './Stage.vue'
import SkeletonOverlay from './SkeletonOverlay.vue'

const props = defineProps<{ project: Project }>()
const emit = defineEmits<{ update: [draft: Project] }>()
const selected = ref('Body')
const show = ref(true)
const kinematics = ref<'fk' | 'ik'>('ik')
const mix = ref(1)
const height = ref(0)
const horizontal = ref(0)
const gaze = ref<Point>([0, 0])
const poseName = ref('')
const error = ref('')
const influence = ref<{ point: Point; weight: number }[]>([])
const rotations = ref<SkeletonPose['rotations']>({})
const targets = ref<FootTargets>({})
const prepared = computed(() => prepareCharacter(props.project))
const selectedBone = computed(() => prepared.value?.definition.bones.find(bone=>bone.id===selected.value))
const ground = computed(() => props.project.rig.anchor[1] - props.project.rig.offset[1])
const restFrame = computed(() => prepared.value && forwardKinematics(prepared.value.skeleton))
const restTargets = computed(() => {
 const feet: FootTargets = {}
 for (const leg of catLegs) {
  const foot = restFrame.value?.get(limbBones(leg).paw)
  if (foot) feet[leg] = foot.pivot
 }
 return feet
})
const currentTargets = computed(() => ({ ...restTargets.value, ...targets.value }))
const result = computed(() => {
 const setup = prepared.value
 if (!setup) return
 const pose: SkeletonPose = { position: [horizontal.value, bodyHeight(height.value)], rotations: rotations.value }
 const useIK = kinematics.value === 'ik' && (Object.keys(targets.value).length > 0 || height.value !== 0 || horizontal.value !== 0)
 return useIK ? solveFeet(setup.skeleton, pose, currentTargets.value, mix.value)
  : { pose, frame: forwardKinematics(setup.skeleton, pose), residuals: {} }
})
const output = computed(() => {
 if (!prepared.value || !result.value) return
 const pose = skinPose(prepared.value.skin, result.value.frame)
 return gaze.value.some(Boolean) ? applyNaturalFace(pose, { gaze: gaze.value, blink: 0 }) : pose
})
const angle = computed(() => rotations.value[selected.value] ?? 0)
function setAngle(value: number) {
 if (Number.isFinite(value)) rotations.value = { ...rotations.value, [selected.value]: value }
}
function moveTarget(leg: CatLeg, point: Point) {
 kinematics.value = 'ik'
 targets.value = { ...targets.value, [leg]: aboveGround(point, restTargets.value[leg]?.[1] ?? ground.value) }
}
function rotateBone(id: string, point: Point) {
 const sample = result.value?.frame.get(id)
 const bone = prepared.value?.definition.bones.find(item=>item.id===id)
 if (!sample || !bone) return
 const delta = angleDelta(direction(sample.pivot, point) - direction(sample.pivot, sample.end))
 setAngle(clamp(sample.rotation - bone.rotation + delta, ...bone.limits))
}
function resetPose() {
 height.value = 0
 horizontal.value = 0
 gaze.value = [0, 0]
 rotations.value = {}
 targets.value = {}
}
function savePose() {
 if (!output.value || !poseName.value.trim()) return
 const draft = clone(props.project)
 let number = draft.poses.length + 1
 while (draft.poses.some(item=>item.id===`rig-pose-${number}`) || draft.clips.some(item=>item.id===`rig-pose-${number}`)) number++
 draft.poses.push({ id: `rig-pose-${number}`, name: poseName.value.trim(), parts: clone(output.value) })
 emit('update', validate(draft))
 poseName.value = ''
}
function applyRest() {
 if (!prepared.value || !result.value || !output.value) return
 try {
  emit('update', validate(bakeRestPose(props.project, prepared.value, result.value.frame, output.value)))
  error.value = ''
  resetPose()
 } catch (failure) { error.value = (failure as Error).message }
}
watch(prepared, setup => {
 if (setup && !setup.definition.bones.some(bone=>bone.id===selected.value)) selected.value=setup.definition.bones[0].id
})
const boneLabel = (bone: BoneDefinition) => prepared.value?.character.anatomy.regions.find(item=>item.id===bone.id)?.name ?? bone.id
</script>

<template>
 <main class="secondary-view motion-workspace">
  <section class="secondary-main">
   <div class="secondary-heading"><Icon name="layers" :size="21"/><div><h1>骨骼与姿态</h1></div></div>
   <Stage v-if="prepared && output && result" :rig="project.rig" :pose="output" :guides="show" label="绑骨姿态画布">
    <template v-if="show" #overlay>
     <SkeletonOverlay :skeleton="prepared.skeleton" :frame="result.frame" :offset="project.rig.offset" :selected="selected"
      :targets="kinematics==='ik' ? currentTargets : undefined" :ground="ground" :rotate="kinematics==='fk'"
      :center="result.frame.get('Body')?.pivot" draggable @select="selected=$event" @target="moveTarget" @rotate="rotateBone"/>
     <g v-if="influence.length" class="weight-markers" :transform="`translate(${project.rig.offset.join(' ')})`">
      <circle v-for="({point,weight},i) in influence" :key="i" :cx="point[0]" :cy="point[1]" :r="1 + weight*3" :opacity=".2 + weight*.8"/>
     </g>
    </template>
   </Stage>
   <p v-else>这个角色还没有骨架定义。</p>
  </section>
  <aside v-if="prepared" class="secondary-side">
   <div class="panel-heading"><div class="heading-label"><Icon name="sliders" :size="16"/><h2>姿态控制</h2></div></div>
   <div class="side-fields">
    <label class="toggle-row"><span>显示骨骼和目标</span><input v-model="show" class="switch" type="checkbox"/></label>
    <label class="stack">求解方式<select v-model="kinematics"><option value="ik">IK · 脚掌目标</option><option value="fk">FK · 关节角度</option></select></label>
    <label v-if="kinematics==='ik'" class="stack">IK 混合<input v-model.number="mix" type="range" min="0" max="1" step=".05"/></label>
    <label class="stack">骨骼<select v-model="selected"><option v-for="bone in prepared.definition.bones" :key="bone.id" :value="bone.id">{{ boneLabel(bone) }}</option></select></label>
    <label v-if="selectedBone" class="stack">局部角度 <output>{{ angle }}°</output><input type="range" :min="selectedBone.limits[0]"
     :max="selectedBone.limits[1]" :value="angle" step="1" aria-label="局部角度" @input="setAngle(Number(($event.target as HTMLInputElement).value))"/></label>
    <label class="stack">身体高度 <output>{{ -height }}</output><input v-model.number="height" type="range" min="-16" max="18" step=".5" aria-label="身体高度"/></label>
    <label class="stack">重心前后 <output>{{ horizontal }}</output><input v-model.number="horizontal" type="range" min="-14" max="14" step=".5" aria-label="重心前后"/></label>
    <label class="stack">视线水平<input v-model.number="gaze[0]" type="range" min="-1" max="1" step=".05"/></label>
    <label class="stack">视线垂直<input v-model.number="gaze[1]" type="range" min="-1" max="1" step=".05"/></label>
    <button class="text-btn outlined" type="button" @click="resetPose">恢复标准姿态</button>
    <label class="stack">姿态名称<input v-model.trim="poseName" maxlength="60"/></label>
    <button class="text-btn outlined" type="button" :disabled="!poseName" @click="savePose">保存为姿态资产</button>
    <button class="text-btn outlined" type="button" @click="applyRest">设为项目静止姿态</button>
    <RigDefinitionEditor :project="project" :setup="prepared" :selected="selected" @update="emit('update',$event)" @influence="influence=$event"/>
    <p v-if="prepared.skin.unsupported.length">这些路径保留 SVG 形态：{{ prepared.skin.unsupported.join('、') }}</p>
    <p v-if="error" class="inline-error" role="alert">{{ error }}</p>
   </div>
  </aside>
 </main>
</template>
