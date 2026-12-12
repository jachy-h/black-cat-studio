<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { resolveAnatomy } from '../../packages/animation-core/anatomy'
import type { PreparedCharacter } from '../../packages/animation-core/character'
import type { BoneDefinition } from '../../packages/animation-core/skeleton'
import { mapPath, type BoneWeight } from '../../packages/animation-core/skinning'
import type { Point, Project } from '../../packages/animation-core/types'
import { clone, validate } from '../files'
import { removeBone } from '../rig-editing'

const props = defineProps<{ project: Project; setup: PreparedCharacter; selected: string }>()
const emit = defineEmits<{ update: [draft: Project]; influence: [points: { point: Point; weight: number }[]] }>()
const error = ref('')
const regionId = ref('Body')
const boneId = ref('')
const scale = ref(1)
const bindPart = ref('Body')
const bindBones = ref<string[]>([])
const weightPoint = ref(0)
const weightDraft = ref<BoneWeight[]>([])
const showWeight = ref(false)
const geometryText = ref('')
const regions = computed(() => resolveAnatomy(props.project.rig, props.setup.character.anatomy))
const region = computed(() => regions.value.find(item => item.region.id === regionId.value))
const bone = computed(() => props.setup.definition.bones.find(item => item.id === props.selected))
const bindingParts = computed(() => props.project.rig.parts.filter(part => part.id !== 'Root' && (part.path || part.controlPoints)))
const currentSkin = computed(() => props.setup.skin.parts.get(bindPart.value))
const parentOptions = computed(() => {
 const byId = new Map(props.setup.definition.bones.map(item => [item.id, item]))
 return props.setup.definition.bones.filter(item => {
  let ancestor: BoneDefinition | undefined = item
  while (ancestor) {
   if (ancestor.id === props.selected) return false
   ancestor = ancestor.parent ? byId.get(ancestor.parent) : undefined
  }
  return true
 })
})
const number = (event: Event) => (event.target as HTMLInputElement).valueAsNumber
const value = (event: Event) => (event.target as HTMLInputElement).value

watch(region, item => {
 geometryText.value = item?.geometry?.controlPoints ? JSON.stringify(item.geometry.controlPoints) : item?.geometry?.path ?? ''
}, { immediate: true })
watch([bindPart, () => props.setup], () => {
 bindBones.value = [...new Set(currentSkin.value?.weights.flatMap(row => row.map(weight => weight.bone)) ??
  [props.setup.skin.rigid.get(bindPart.value) ?? props.selected])]
 weightPoint.value = 0
}, { immediate: true })
watch([currentSkin, weightPoint], () => {
 weightDraft.value = clone(currentSkin.value?.weights[weightPoint.value] ?? [])
}, { immediate: true })
watch([showWeight, currentSkin, () => props.selected], () => {
 const skin = currentSkin.value
 emit('influence', showWeight.value && skin ? skin.shape.points.map((point, index) =>
  ({ point, weight: skin.weights[index].find(item => item.bone === props.selected)?.weight ?? 0 })) : [])
})

function update(change: (draft: Project) => void) {
 try {
  const draft = clone(props.project)
  draft.character = clone(props.setup.character)
  change(draft)
  emit('update', validate(draft))
  error.value = ''
 } catch (failure) { error.value = (failure as Error).message }
}
function editBone(change: (item: BoneDefinition) => void) {
 update(draft => {
  draft.character!.skeleton = clone(props.setup.definition)
  const current = draft.character!.skeleton.bones.find(item => item.id === props.selected)
  if (current) change(current)
 })
}
function addBone() {
 const id = boneId.value.trim()
 if (!id) return
 update(draft => {
  draft.character!.skeleton = clone(props.setup.definition)
  draft.character!.skeleton.bones.push({ id, parent: props.selected, offset: [10, 0], length: 14, rotation: 0, limits: [-35, 35] })
 })
}
function deleteBone() {
 update(draft => {
  draft.character!.skeleton = clone(props.setup.definition)
  removeBone(draft.character!, props.setup, props.selected)
 })
}
function editRegionAnchor(axis: number, next: number) {
 update(draft => {
  const item = draft.character!.anatomy.regions.find(candidate => candidate.id === regionId.value)!
  item.anchor = [...region.value!.anchor]
  item.anchor[axis] = next
 })
}
function shapePart(draft: Project) {
 const id = region.value?.geometry?.id
 return draft.rig.parts.find(part => part.id === id)!
}
function applyShape() {
 update(draft => {
  const part = shapePart(draft)
  if (part.controlPoints) part.controlPoints = JSON.parse(geometryText.value)
  else part.path = geometryText.value.trim()
 })
}
function scaleShape() {
 if (!Number.isFinite(scale.value) || scale.value <= 0) return
 update(draft => {
  const part = shapePart(draft)
  const [px, py] = part.pivot
  const transform = ([x, y]: Point): Point => [px + (x - px) * scale.value, py + (y - py) * scale.value]
  if (part.controlPoints) part.controlPoints = part.controlPoints.map(transform)
  else if (part.path) {
   const path = mapPath(part.path, transform)
   if (!path) throw new Error('这个路径适合直接编辑 SVG 命令。')
   part.path = path
  }
 })
}
function binding(weights?: BoneWeight[][]) {
 update(draft => {
  draft.character!.bindings = (draft.character!.bindings ?? []).filter(item => item.part !== bindPart.value)
  draft.character!.bindings.push({ part: bindPart.value, bones: [...bindBones.value], weights })
 })
}
function applyWeights() {
 const skin = currentSkin.value
 if (!skin || !skin.weights[weightPoint.value]) return
 binding(skin.weights.map((row, index) => index === weightPoint.value ? clone(weightDraft.value) : row))
}
</script>

<template>
 <details class="motion-fields">
  <summary>身体区域与造型</summary>
  <label class="stack">区域<select v-model="regionId"><option v-for="item in regions" :key="item.region.id" :value="item.region.id">{{ item.region.name }}</option></select></label>
  <template v-if="region">
   <label v-for="(axis,index) in ['X','Y']" :key="axis" class="stack">锚点 {{ axis }}<input type="number" step=".1" :value="region.anchor[index]" @change="editRegionAnchor(index,number($event))"/></label>
   <template v-if="region.geometry">
    <label v-for="(axis,index) in ['X','Y']" :key="axis" class="stack">旋转中心 {{ axis }}<input type="number" step=".1" :value="region.pivot[index]" @change="update(draft=>{shapePart(draft).pivot[index]=number($event)})"/></label>
    <label class="stack">绘制层<input type="number" :value="region.geometry.z" @change="update(draft=>{shapePart(draft).z=number($event)})"/></label>
    <template v-if="region.geometry.path || region.geometry.controlPoints">
     <label class="stack">轮廓倍率<input v-model.number="scale" type="number" min=".5" max="1.5" step=".05"/></label>
     <button class="text-btn outlined" @click="scaleShape">调整比例</button>
     <label class="stack">{{ region.geometry.controlPoints ? '曲线控制点 JSON' : '静止轮廓 SVG 路径' }}<textarea v-model="geometryText" rows="3"/></label>
     <button class="text-btn outlined" @click="applyShape">应用轮廓</button>
    </template>
   </template>
  </template>
 </details>
 <details class="motion-fields">
  <summary>骨骼结构与关节限制</summary>
  <template v-if="bone">
   <label v-if="bone.parent" class="stack">父骨骼<select :value="bone.parent" @change="editBone(item=>{item.parent=value($event)})"><option v-for="option in parentOptions" :key="option.id" :value="option.id">{{ option.id }}</option></select></label>
   <label v-for="(axis,index) in ['X','Y']" :key="axis" class="stack">局部位置 {{ axis }}<input type="number" step=".1" :value="bone.offset[index]" @change="editBone(item=>{item.offset[index]=number($event)})"/></label>
   <label class="stack">长度<input type="number" min="0" step=".1" :value="bone.length" @change="editBone(item=>{item.length=number($event)})"/></label>
   <label class="stack">默认角度<input type="number" step=".1" :value="bone.rotation" @change="editBone(item=>{item.rotation=number($event)})"/></label>
   <label class="stack">最小偏角<input type="number" max="0" :value="bone.limits[0]" @change="editBone(item=>{item.limits[0]=number($event)})"/></label>
   <label class="stack">最大偏角<input type="number" min="0" :value="bone.limits[1]" @change="editBone(item=>{item.limits[1]=number($event)})"/></label>
   <label class="toggle-row"><span>在骨架中显示</span><input class="switch" type="checkbox" :checked="bone.debug!==false" @change="editBone(item=>{item.debug=($event.target as HTMLInputElement).checked})"/></label>
  </template>
  <label class="stack">新骨骼 ID<input v-model="boneId" placeholder="例如 TailTip"/></label>
  <div class="behavior-buttons">
   <button class="text-btn outlined" :disabled="!boneId.trim()" @click="addBone">添加子骨骼</button>
   <button class="text-btn outlined" :disabled="!bone?.parent" @click="deleteBone">删除选中骨骼</button>
  </div>
 </details>
 <details class="motion-fields">
  <summary>蒙皮绑定与权重</summary>
  <label class="stack">绑定部件<select v-model="bindPart"><option v-for="part in bindingParts" :key="part.id" :value="part.id">{{ part.id }}</option></select></label>
  <label class="stack">影响骨骼<select v-model="bindBones" multiple size="4"><option v-for="item in setup.definition.bones" :key="item.id" :value="item.id">{{ item.id }}</option></select></label>
  <button class="text-btn outlined" :disabled="!bindBones.length" @click="binding()">应用绑定并重算权重</button>
  <label v-if="currentSkin" class="toggle-row"><span>显示选中骨骼的权重</span><input v-model="showWeight" class="switch" type="checkbox"/></label>
  <template v-if="currentSkin">
   <label class="stack">路径锚点或控制柄<select v-model.number="weightPoint"><option v-for="(point,index) in currentSkin.shape.points" :key="index" :value="index">{{ index + 1 }} · {{ point.join(', ') }}</option></select></label>
   <label v-for="weight in weightDraft" :key="weight.bone" class="stack">{{ weight.bone }}<input v-model.number="weight.weight" type="number" min="0" step=".05"/></label>
   <button class="text-btn outlined" @click="applyWeights">应用控制点权重</button>
  </template>
 </details>
 <p v-if="error" class="inline-error" role="alert">{{ error }}</p>
</template>
