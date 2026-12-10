<script setup lang="ts">
import {computed,ref} from 'vue'
import type {Channel, Clip, Ease, Key, Part, Point, Rig, Value} from '../../packages/animation-core/types'
import {categories,channelNames,partNames} from '../editor'
import {channels,eases} from '../files'
import Icon from './Icon.vue'
const props=defineProps<{rig:Rig;part:string;channel:Channel;clip?:Clip;frame?:Key;field:(channel:Channel)=>Value|undefined;overlays:string[];clips:Clip[];poses:{id:string;name:string}[]}>()
const emit=defineEmits<{part:[part:string];channel:[channel:Channel];value:[channel:Channel,value:Value];ease:[ease:Ease];resize:[number];clip:[key:keyof Clip,value:Clip[keyof Clip]];overlay:[id:string]}>()
const groups = [
  {name:'主体',parts:['Root','Body','Head','Tail']}, {name:'面部',parts:['EarLeft','EarRight','EyeLeft','EyeRight','PupilLeft','PupilRight','EyeHighlights','EyeHighlightRight']},
  {name:'四肢',parts:['FrontLegNear','FrontLegFar','HindLegNear','HindLegFar']},
]
const current=computed(()=>props.rig.parts.find(part=>part.id===props.part))
const view=ref<'part'|'animation'>('part')
const layerId=ref('')
const target=(event:Event)=>(event.target as HTMLInputElement).value
const display=(value:Value|undefined)=>typeof value==='number'?Number(value.toFixed(3)):value
function pair(channel:Channel,index:number) {
 const value=props.field(channel) as Point|undefined
 return display(value?.[index])??0
}
function setPair(channel:Channel,index:number,event:Event) {
 const value=target(event)
 if (!value.trim()) return
 const point=[...(props.field(channel) as Point)]
 point[index]=Number(value)
 emit('value',channel,point as Point)
}
function setNumber(channel:Channel,event:Event) {
 const value=target(event)
 if (!value.trim()) return
 emit('value',channel,channel==='opacity'?Math.max(0,Math.min(1,Number(value)/100)):Number(value))
}
function tailEdit(i:number,index:number,event:Event) {
 const value=target(event)
 if (!value.trim()) return
 const points=(props.field('controlPoints') as Point[]).map(p=>[...p] as Point)
 points[i][index]=Number(value)
 emit('value','controlPoints',points)
}
const pairFields:{id:Channel;name:string;labels:string[];step:number}[]=[
 {id:'position',name:'位置',labels:['X','Y'],step:1},{id:'scale',name:'缩放',labels:['X','Y'],step:.01},{id:'pivot',name:'旋转中心',labels:['X','Y'],step:1},
]
const leftover=(part:Part)=>!groups.some(group=>group.parts.includes(part.id))
const layerNames: Record<string,string>={local:'局部动作',expression:'表情',effect:'特效'}
const easesCn:Record<Ease,string>={linear:'线性',in:'缓入',out:'缓出',inOut:'缓入缓出',step:'离散切换'}
</script>

<template>
 <aside class="inspector">
  <div class="panel-heading"><div class="heading-label"><Icon name="sliders" :size="16"/><h2>属性检查器</h2></div></div>
  <div class="inspector-tabs"><button :class="{active:view==='part'}" @click="view='part'">部件</button><button :class="{active:view==='animation'}" @click="view='animation'">动画</button></div>
  <div class="inspector-scroll">
   <template v-if="view==='part'">
    <div class="part-picker">
     <span class="part-icon"><Icon name="box" :size="18"/></span>
     <div><label for="rig-part">当前部件</label>
     <select id="rig-part" :value="part" @change="emit('part',target($event))">
       <optgroup v-for="group in groups" :key="group.name" :label="group.name"><option v-for="item in rig.parts.filter(p=>group.parts.includes(p.id))" :key="item.id" :value="item.id">{{ item.id }} · {{ partNames[item.id] }}</option></optgroup>
       <optgroup label="特效与自定义部件"><option v-for="item in rig.parts.filter(leftover)" :key="item.id" :value="item.id">{{ item.id }}</option></optgroup>
     </select></div>
    </div>
    <template v-if="current">
     <section class="inspector-section">
      <h3>变换</h3>
      <div v-for="spec in pairFields" :key="spec.id" class="property">
       <label :for="spec.id+'-0'" @click="emit('channel',spec.id)">{{ spec.name }}</label>
       <div class="pair">
        <label v-for="(axis,index) in spec.labels" :key="axis" class="input-wrap"><span>{{ axis }}</span><input :id="spec.id+'-'+index" type="number" :step="spec.step" :value="pair(spec.id,index)" :aria-label="spec.name+' '+axis" @focus="emit('channel',spec.id)" @change="setPair(spec.id,index,$event)"/></label>
       </div>
      </div>
      <div class="property"><label for="rotation">旋转</label><label class="input-wrap"><span>∠</span><input id="rotation" type="number" :value="display(field('rotation'))" @focus="emit('channel','rotation')" @change="setNumber('rotation',$event)"/><span>°</span></label></div>
     </section>
     <section class="inspector-section">
      <h3>外观</h3>
      <div class="property"><label for="opacity">不透明度</label><label class="input-wrap"><input id="opacity" type="number" min="0" max="100" :value="display(Number(field('opacity'))*100)" @focus="emit('channel','opacity')" @change="setNumber('opacity',$event)"/><span>%</span></label></div>
      <div class="property"><label for="order">图层顺序</label><label class="input-wrap"><Icon name="layers" :size="13"/><input id="order" type="number" :value="display(field('z'))" @focus="emit('channel','z')" @change="setNumber('z',$event)"/></label></div>
      <label class="toggle-row"><span><Icon name="eye" :size="14"/>可见</span><input type="checkbox" class="switch" :checked="Boolean(field('visibility'))" @change="emit('value','visibility',($event.target as HTMLInputElement).checked)"/></label>
     </section>
     <details class="inspector-section geometry-fields" v-if="field('path') || field('controlPoints')"><summary>路径与控制点</summary>
      <template v-if="field('controlPoints')">
       <div v-for="(point,i) in (field('controlPoints') as Point[])" :key="i" class="property">
        <label>控制点 {{ i+1 }}</label><div class="pair"><label v-for="(coord,k) in point" :key="k" class="input-wrap"><span>{{ k?'Y':'X' }}</span><input type="number" :aria-label="`控制点 ${i+1} ${k?'Y':'X'}`" :value="display(coord)" @change="tailEdit(i,k,$event)"/></label></div>
       </div>
      </template>
      <label v-else class="stack">Bézier 路径<textarea aria-label="Bézier 路径" :value="String(field('path'))" rows="4" @change="emit('value','path',target($event))"/></label>
     </details>
    </template>
    <section v-if="clip" class="inspector-section">
     <h3><Icon name="diamond" :size="13"/>关键帧</h3>
     <div class="property"><label for="key-channel">属性通道</label><select id="key-channel" :value="channel" @change="emit('channel',target($event) as Channel)"><option v-for="item in channels" :key="item" :value="item">{{channelNames[item]}}</option></select></div>
     <div class="property"><label for="key-ease">插值</label><select id="key-ease" :value="frame?.ease??'inOut'" :disabled="!frame" @change="emit('ease',target($event) as Ease)"><option v-for="ease in eases" :key="ease" :value="ease">{{easesCn[ease]}}</option></select></div>
    </section>
   </template>
   <template v-else>
    <section v-if="clip" class="inspector-section anim-properties">
     <h3>{{clip.name}} <small>{{categories.find(c=>c.id===clip?.category)?.name}}</small></h3>
     <label class="stack">时长（毫秒）<input type="number" min="100" step="100" :value="clip.duration" @change="target($event).trim() && emit('resize',Number(target($event)))"/></label>
     <label class="stack">起始姿态<select :value="clip.startPose" @change="emit('clip','startPose',target($event))"><option v-for="p in poses" :key="p.id" :value="p.id">{{p.name}}</option></select></label>
     <label class="stack">结束姿态<select :value="clip.endPose" @change="emit('clip','endPose',target($event))"><option v-for="p in poses" :key="p.id" :value="p.id">{{p.name}}</option></select></label>
     <label class="stack">混合方式<select :value="clip.blend" @change="emit('clip','blend',target($event))"><option value="replace">覆盖</option><option value="add">叠加</option></select></label>
     <label class="stack">图层<select :value="clip.layer" @change="emit('clip','layer',Number(target($event)))"><option :value="1">1 · 全身动作</option><option :value="2">2 · 局部动作</option><option :value="3">3 · 表情</option><option :value="4">4 · 特效</option></select></label>
     <label class="stack">权重 <output>{{clip.weight}}</output><input type="range" min="0" max="1" step=".05" :value="clip.weight" @change="emit('clip','weight',Number(target($event)))"/></label>
     <label class="stack">优先级<input type="number" :value="clip.priority" @change="emit('clip','priority',Number(target($event)))"/></label>
     <label class="stack">中断策略<select :value="clip.interrupt" @change="emit('clip','interrupt',target($event))"><option value="immediate">立即中断</option><option value="safe">安全时机</option><option value="locked">不可中断</option></select></label>
    </section>
    <section class="inspector-section overlay-editor">
     <h3><Icon name="layers" :size="14"/>叠加动画</h3>
     <div class="layer-input"><select v-model="layerId" aria-label="选择叠加动画"><option value="">选择图层</option><optgroup v-for="kind in ['local','expression','effect']" :key="kind" :label="layerNames[kind]"><option v-for="item in clips.filter(c=>c.category===kind && c.id!==clip?.id && !overlays.includes(c.id))" :key="item.id" :value="item.id">{{item.name}}</option></optgroup></select><button class="icon-btn" title="添加叠加动画" aria-label="添加叠加动画" :disabled="!layerId" @click="emit('overlay',layerId);layerId=''"><Icon name="plus" :size="15"/></button></div>
     <div v-for="item in overlays" :key="item" class="overlay-item">{{clips.find(c=>c.id===item)?.name}}<button class="icon-btn" title="移除叠加动画" :aria-label="'移除 '+item" @click="emit('overlay',item)"><Icon name="close" :size="13"/></button></div>
    </section>
   </template>
  </div>
  <div class="inspector-footer"><Icon name="layers" :size="13"/>{{rig.parts.length}} 个部件 <span>SVG Rig</span></div>
 </aside>
</template>
