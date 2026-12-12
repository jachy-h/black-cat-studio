<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { drawSvg, facingTransform, geometry, matrixString, type Facing } from '../../packages/svg-renderer'
import type { Point, Pose, Rig } from '../../packages/animation-core/types'
import { dragTransform, transformPoint, type TransformChannel, type TransformHandle, type TransformValues } from '../transform'
const props = withDefaults(defineProps<{
 rig: Rig; pose: Pose; selected?: string; clean?: boolean; guides?: boolean; bones?: boolean;
 bg?: string; zoom?: number; tool?: string; ghosts?: Pose[]; reference?: string; referencePose?: string;
 referenceOpacity?: number; label?: string; onlyReference?: boolean; facing?: Facing; highlight?: boolean;
}>(), { selected:'', bg:'checker', zoom:1, tool:'select', referencePose:'stand', referenceOpacity:.46, facing:'right' })
const emit = defineEmits<{
 select:[part:string]; transformStart:[part:string,channel:TransformChannel]
 transformPreview:[delta:TransformValues]; transformEnd:[]; transformCancel:[]
}>()
const transformTool = computed(() => !props.clean && ['position','scale','rotation','pivot'].includes(props.tool))
const svg = computed(() => drawSvg(props.rig,props.pose,'preview',(props.highlight || props.bones || transformTool.value) && !props.clean ? props.selected : ''))
const parts = computed(() => geometry(props.rig,props.pose))
const pivots = computed(() => props.bones && !props.clean ? parts.value.filter(part=>part.visible && !part.clip && part.z<45) : [])
const selectedGeometry = computed(() => parts.value.find(part=>part.id===props.selected))
const gizmoPart = computed(() => transformTool.value && selectedGeometry.value?.visible ? selectedGeometry.value : undefined)
const scaleAxes = computed(() => {
 const [a,b,c,d] = gizmoPart.value?.matrix ?? [1,0,0,1,0,0]
 const x = Math.hypot(a,b) || 1, y = Math.hypot(c,d) || 1
 return {x:[a/x*26,b/x*26],y:[c/y*26,d/y*26],corner:[a/x*26+c/y*26,b/x*26+d/y*26]}
})
const pivotById = computed(() => Object.fromEntries(pivots.value.map(part=>[part.id,part.pivot])))
const view = ref<SVGSVGElement>()
const camera = ref<SVGGElement>()
const character = ref<SVGGElement>()
const characterTransform = computed(() => {
 const transform = facingTransform(props.rig, props.facing)
 return transform ? matrixString(transform) : undefined
})
defineExpose({ view, character })
type TransformDrag = {
 pointer: number; handle: TransformHandle; inverse: DOMMatrix; start: Point; pivot: Point;
 local: DOMMatrix; scale: Point; screenStart: Point; moved: boolean
}
const dragging = ref<TransformDrag>()
const pan = ref<Point>([0,0])
const start = ref<{x:number;y:number;offset:Point;ratio:number}>()
const pivot = computed(() => props.rig.anchor)
const preset: Record<string,[number,number,number,number]> = {stand:[63,65,160,152],sit:[83,60,132,157],lie:[40,105,195,110],curl:[60,88,162,125],run:[42,40,217,192]}
const refBox = computed(() => props.reference?.startsWith('data:') ? [0,0,props.rig.width,props.rig.height] : preset[props.referencePose] ?? preset.stand)
const refHref = computed(() => props.referencePose==='curl' && !props.reference?.startsWith('data:') ? `${import.meta.env.BASE_URL}assets/references/sleep.png` : props.reference)
watch(() => props.zoom, zoom => { if (zoom===1) pan.value=[0,0] })

function startPan(event: PointerEvent) {
 if (props.tool !== 'hand' && event.button !== 1) return
 const rect = view.value!.getBoundingClientRect()
 start.value = {x:event.clientX,y:event.clientY,offset:[...pan.value],ratio:Math.min(rect.width/props.rig.width,rect.height/props.rig.height)}
 view.value?.setPointerCapture(event.pointerId)
}
function startTransform(event:PointerEvent, handle:TransformHandle) {
 if (!event.isPrimary || event.button!==0) return
 const part = gizmoPart.value
 const screen = camera.value?.getScreenCTM()
 if (!part || !screen) return
 const parent = part.parent ? parts.value.find(item=>item.id===part.parent)?.matrix : undefined
 const parentMatrix = new DOMMatrix(parent ?? [1,0,0,1,...props.rig.offset])
 const screenMatrix = new DOMMatrix([screen.a,screen.b,screen.c,screen.d,screen.e,screen.f])
 const inverse = screenMatrix.multiply(parentMatrix).inverse()
 const local = parentMatrix.inverse().multiply(new DOMMatrix(part.matrix))
 const scale = props.pose[part.id].scale as Point
 if (!Number.isFinite(inverse.a) || (handle!=='position' && handle!=='rotation' && !Number.isFinite(local.inverse().a))) return
 const screenStart:Point = [event.clientX,event.clientY]
 dragging.value = {
  pointer:event.pointerId, handle, inverse, start:transformPoint(inverse,screenStart),
  pivot:transformPoint(parentMatrix.inverse(),part.pivot), local, scale:[...scale], screenStart, moved:false,
 }
 view.value?.setPointerCapture(event.pointerId)
 emit('transformStart',part.id,handle.startsWith('scale')?'scale':handle as TransformChannel)
}
function movePointer(event:PointerEvent) {
 const edit = dragging.value
 if (edit?.pointer===event.pointerId) {
  const screenPoint:Point = [event.clientX,event.clientY]
  if (!edit.moved && Math.hypot(screenPoint[0]-edit.screenStart[0],screenPoint[1]-edit.screenStart[1])<2) return
  edit.moved=true
  emit('transformPreview',dragTransform(edit.handle,edit.start,transformPoint(edit.inverse,screenPoint),edit.pivot,edit.local,edit.scale,event.shiftKey))
  return
 }
 const drag=start.value
 if (drag) pan.value=[drag.offset[0]+(event.clientX-drag.x)/drag.ratio,drag.offset[1]+(event.clientY-drag.y)/drag.ratio]
}
function cancelPointer() {
 start.value=undefined
 if (!dragging.value) return
 dragging.value=undefined
 emit('transformCancel')
}
function endPointer(event:PointerEvent) {
 start.value=undefined
 if (dragging.value?.pointer!==event.pointerId) return
 movePointer(event)
 dragging.value=undefined
 emit('transformEnd')
}
watch([()=>props.tool,()=>props.clean,()=>props.selected],cancelPointer)
function choose(event:MouseEvent) {
 if (props.clean || props.tool==='hand') return
 const target = (event.target as Element).closest('[data-part]')
 if (target) emit('select',target.getAttribute('data-part')!)
}
</script>

<template>
 <div class="stage" :class="[bg, { clean, grabbing: !!start || !!dragging, hand: tool==='hand' }]" :aria-label="label ?? '实时角色画布'">
  <svg ref="view" class="scene-svg" :viewBox="`0 0 ${rig.width} ${rig.height}`" @pointerdown="startPan" @pointermove="movePointer" @pointerup="endPointer" @pointercancel="cancelPointer" @lostpointercapture="cancelPointer" @click="choose">
    <g ref="camera" :transform="`translate(${pivot[0]+pan[0]} ${pivot[1]+pan[1]}) scale(${zoom}) translate(${-pivot[0]} ${-pivot[1]})`">
     <g v-if="guides && !clean" class="scene-guides">
      <path :d="`M -1000 ${pivot[1]} H 1000 M ${pivot[0]} 0 V ${rig.height}`" class="guide-lines"/>
      <path :d="`M ${pivot[0]} ${pivot[1]} h 15 m -15 0 v -15`" class="axis"/>
      <circle :cx="pivot[0]" :cy="pivot[1]" r="2.7" class="anchor-point"/>
     </g>
     <template v-if="!clean">
      <g v-for="(ghost,index) in ghosts" :key="index" :opacity="index ? .15 : .23" class="onion" v-html="drawSvg(rig,ghost,`ghost-${index}`)"/>
     </template>
     <g v-if="!onlyReference" ref="character" :transform="characterTransform" v-html="svg"/>
     <image v-if="(!clean || onlyReference) && refHref" :x="refBox[0]" :y="refBox[1]" :width="refBox[2]" :height="refBox[3]" :href="refHref" :opacity="referenceOpacity" class="reference-overlay"/>
     <g v-if="!clean && $slots.overlay" :transform="characterTransform"><slot name="overlay"/></g>
     <g v-if="bones && !clean" class="bone-layer">
      <template v-for="part in pivots" :key="part.id">
       <line v-if="part.parent && pivotById[part.parent]" :x1="pivotById[part.parent][0]" :y1="pivotById[part.parent][1]" :x2="part.pivot[0]" :y2="part.pivot[1]"/>
       <circle :cx="part.pivot[0]" :cy="part.pivot[1]" :r="selected===part.id?3.5:2" :class="{active:selected===part.id}"/>
      </template>
      <template v-if="selectedGeometry?.controls">
       <polyline :points="selectedGeometry.controls.map(p=>p.join(',')).join(' ')"/>
       <circle v-for="(p,i) in selectedGeometry.controls" :key="i" :cx="p[0]" :cy="p[1]" r="3" class="active"/>
      </template>
     </g>
     <g v-if="gizmoPart" class="transform-gizmo" :transform="`translate(${gizmoPart.pivot.join(' ')})`">
      <template v-if="tool==='position' || tool==='pivot'">
       <g :data-transform-handle="tool" class="gizmo-handle" @pointerdown.stop.prevent="startTransform($event,tool as TransformHandle)">
        <title>{{ tool==='position' ? '拖动部件位置' : '拖动旋转中心' }}</title>
        <circle r="11" class="gizmo-hit"/>
        <circle :r="tool==='pivot'?6:8" class="gizmo-chip"/>
        <path v-if="tool==='position'" d="M -5 0 H 5 M 0 -5 V 5 M -5 0 l 2 -2 M -5 0 l 2 2 M 5 0 l -2 -2 M 5 0 l -2 2 M 0 -5 l -2 2 M 0 -5 l 2 2 M 0 5 l -2 -2 M 0 5 l 2 -2"/>
        <path v-else d="M -9 0 H 9 M 0 -9 V 9"/>
       </g>
      </template>
      <template v-else-if="tool==='rotation'">
       <circle r="2.1" class="gizmo-chip"/>
       <circle r="24" class="gizmo-ring"/>
       <g data-transform-handle="rotation" class="gizmo-handle gizmo-rotate" @pointerdown.stop.prevent="startTransform($event,'rotation')">
        <title>沿圆环拖动旋转，可按住 Shift 以 15° 为单位调整</title>
        <circle r="24" class="gizmo-ring-hit"/>
        <circle cy="-24" r="4.5" class="gizmo-chip"/>
       </g>
      </template>
      <template v-else>
       <circle r="2.1" class="gizmo-chip"/>
       <path :d="`M 0 0 L ${scaleAxes.x.join(' ')} L ${scaleAxes.corner.join(' ')} L ${scaleAxes.y.join(' ')} Z`" class="gizmo-axes"/>
       <g v-for="h in (['x','y','corner'] as const)" :key="h" class="gizmo-handle gizmo-scale" :class="`gizmo-scale-${h}`" :data-transform-handle="h==='corner'?'scale':`scale-${h}`" :transform="`translate(${scaleAxes[h].join(' ')})`" @pointerdown.stop.prevent="startTransform($event,h==='corner'?'scale':`scale-${h}`)">
        <title>{{h==='corner'?'等比缩放':h==='x'?'沿 X 轴缩放':'沿 Y 轴缩放'}}</title>
        <circle r="9" class="gizmo-hit"/>
        <rect x="-4" y="-4" width="8" height="8" rx="1.25" class="gizmo-chip"/>
       </g>
      </template>
     </g>
    </g>
  </svg>
  <div v-if="!clean" class="stage-badges"><span>{{ rig.width }} × {{ rig.height }}</span><span>SVG</span></div>
  <span v-if="guides && !clean" class="ground-label">GROUND</span>
 </div>
</template>
