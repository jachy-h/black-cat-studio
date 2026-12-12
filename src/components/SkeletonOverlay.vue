<script setup lang="ts">
import { computed, ref } from 'vue'
import type { FootTargets } from '../../packages/animation-core/kinematics'
import { catLegs, limbBones, type CatLeg, type Skeleton, type SkeletonFrame } from '../../packages/animation-core/skeleton'
import type { Point } from '../../packages/animation-core/types'

const props = defineProps<{
 skeleton: Skeleton; frame: SkeletonFrame; offset: Point; selected?: string;
 targets?: FootTargets; draggable?: boolean; contacts?: readonly CatLeg[];
 center?: Point; ground?: number; trail?: Partial<Record<CatLeg, Point[]>>; reach?: boolean; rotate?: boolean;
}>()
const emit = defineEmits<{ target: [leg: CatLeg, point: Point]; rotate: [bone: string, point: Point]; select: [id: string] }>()
const visibleBones = computed(() => props.skeleton.bones.filter(bone => bone.debug !== false))
const handles = computed(() => catLegs.flatMap(leg => {
 const point = props.targets?.[leg]
 return point ? [{ leg, point }] : []
}))
const ranges = computed(() => !props.reach ? [] : catLegs.flatMap(leg => {
 const ids = limbBones(leg)
 const pivot = props.frame.get(ids.upper)?.pivot
 const upper = props.skeleton.bones.find(bone => bone.id === ids.upper)
 const lower = props.skeleton.bones.find(bone => bone.id === ids.lower)
 return pivot && upper && lower ? [{ leg, pivot, radius: upper.length + lower.length }] : []
}))
const dragging = ref<{ leg?: CatLeg; bone?: string; pointer: number }>()
const layer = ref<SVGGElement>()

function pointerDown(event: PointerEvent, handle: { leg?: CatLeg; bone?: string }) {
 if (!props.draggable || event.button !== 0 || dragging.value) return
 dragging.value = { ...handle, pointer: event.pointerId }
 const target = event.currentTarget as SVGElement
 target.setPointerCapture(event.pointerId)
 if (handle.bone) emit('select', handle.bone)
}
function pointerMove(event: PointerEvent) {
 const drag = dragging.value
 const matrix = layer.value?.getScreenCTM()
 if (!drag || drag.pointer !== event.pointerId || !matrix) return
 const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
 if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return
 if (drag.leg) emit('target', drag.leg, [point.x, point.y])
 else if (drag.bone) emit('rotate', drag.bone, [point.x, point.y])
}
function pointerEnd(event: PointerEvent) {
 if (dragging.value?.pointer === event.pointerId) dragging.value = undefined
}
</script>

<template>
 <g ref="layer" class="motion-overlay" :transform="`translate(${offset.join(' ')})`">
  <path v-if="ground!==undefined" class="motion-ground" :d="`M -400 ${ground} H 500`"/>
  <circle v-for="{ leg, pivot, radius } in ranges" :key="leg" :cx="pivot[0]" :cy="pivot[1]" :r="radius" class="motion-range"/>
  <g v-for="bone in visibleBones" :key="bone.id" :data-bone="bone.id" :class="{ 'active-bone': selected===bone.id }">
   <line :x1="frame.get(bone.id)?.pivot[0]" :y1="frame.get(bone.id)?.pivot[1]"
    :x2="frame.get(bone.id)?.end[0]" :y2="frame.get(bone.id)?.end[1]"/>
   <circle :cx="frame.get(bone.id)?.pivot[0]" :cy="frame.get(bone.id)?.pivot[1]" r="2"/>
   <circle v-if="draggable" class="bone-hit" :cx="frame.get(bone.id)?.pivot[0]" :cy="frame.get(bone.id)?.pivot[1]"
    r="4" @click.stop="emit('select', bone.id)"/>
   <circle v-if="rotate && selected===bone.id && bone.length>=5" class="target-hit"
    :data-bone-rotate="bone.id" :cx="frame.get(bone.id)?.end[0]" :cy="frame.get(bone.id)?.end[1]" r="4.3"
    @pointerdown.stop.prevent="pointerDown($event, {bone:bone.id})" @pointermove.stop="pointerMove" @pointerup="pointerEnd"
    @pointercancel="pointerEnd" @lostpointercapture="pointerEnd"/>
  </g>
  <g v-for="{ leg, point } in handles" :key="leg" :class="{ planted:contacts?.includes(leg) }">
   <polyline v-if="trail?.[leg]" class="paw-trail" :points="trail[leg]?.map(p=>p.join(',')).join(' ')"/>
   <line v-if="frame.get(limbBones(leg).paw)" class="target-error"
    :x1="point[0]" :y1="point[1]" :x2="frame.get(limbBones(leg).paw)?.pivot[0]" :y2="frame.get(limbBones(leg).paw)?.pivot[1]"/>
   <circle :data-foot-target="leg" :class="{ 'target-hit': draggable }" :cx="point[0]" :cy="point[1]" r="4.3"
    @pointerdown.stop.prevent="pointerDown($event, {leg})" @pointermove.stop="pointerMove" @pointerup="pointerEnd"
    @pointercancel="pointerEnd" @lostpointercapture="pointerEnd">
    <title>{{ leg }}</title>
   </circle>
  </g>
  <circle v-if="center" class="motion-center" :cx="center[0]" :cy="center[1]" r="3"/>
 </g>
</template>
