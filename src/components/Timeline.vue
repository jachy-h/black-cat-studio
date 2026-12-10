<script setup lang="ts">
import {computed,ref} from 'vue'
import type {Clip, Key, Track} from '../../packages/animation-core/types'
import {channelNames,partNames} from '../editor'
import Icon from './Icon.vue'
const props=defineProps<{clip?:Clip;time:number;fps:number;speed:number;playing:boolean;part:string;channel:string;keyTime:number|null}>()
const emit=defineEmits<{seek:[time:number];select:[track:Track,key?:Key];move:[track:Track,from:number,to:number];play:[];loop:[];fps:[fps:number];speed:[speed:number];add:[];copy:[];remove:[]}>()
const zoom=ref(1)
const cursor=ref<{row?:Track;from:number;to:number;x:number;rect:DOMRect;span:number}>()
const duration=computed(()=>props.clip?.duration??1000)
const subdivisions=computed(()=>Math.max(4,Math.min(30,Math.ceil(duration.value/400))))
const displayTime = (value:number) => (value/1000).toFixed(2)+'s'
function value(event:PointerEvent,rect:DOMRect,span:number) {
  return Math.min(duration.value,Math.max(0,Math.round((event.clientX-rect.left)*span/rect.width)))
}
function begin(event:PointerEvent,row?:Track,key?:Key) {
 const element = (event.currentTarget as HTMLElement)
 const rect = (row ? element.parentElement! : element).getBoundingClientRect()
 const at = key?.time ?? value(event,rect,duration.value)
 cursor.value={row,from:at,to:at,x:event.clientX,rect,span:duration.value}
 element.setPointerCapture(event.pointerId)
 if (!row) emit('seek',at)
}
function slide(event:PointerEvent) {
 if (!cursor.value) return
 cursor.value.to=value(event,cursor.value.rect,cursor.value.span)
 if (!cursor.value.row) emit('seek',cursor.value.to)
}
function finish(event:PointerEvent) {
 const drag=cursor.value
 if (drag?.row) {
  if (Math.abs(drag.x-event.clientX)>3) emit('move',drag.row,drag.from,drag.to)
  else emit('select',drag.row,drag.row.keys.find(k=>k.time===drag.from))
 }
 cursor.value=undefined
}
const cancel = () => {cursor.value=undefined}
const percent=(time:number)=>`${time/duration.value*100}%`
const isActive=(row:Track)=>props.part===row.part && props.channel===row.channel
const optionNumber=(event:Event)=>Number((event.target as HTMLSelectElement).value)
</script>

<template>
 <section class="timeline" aria-label="时间轴">
  <div class="panel-heading timeline-heading">
   <div class="heading-label"><Icon name="pulse" :size="16"/><h2>时间轴</h2><span v-if="clip" class="heading-divider"/><span v-if="clip" class="timeline-asset">{{ clip.name }}</span></div>
   <div class="button-group">
    <button class="icon-btn" title="添加关键帧" aria-label="添加关键帧" :disabled="!clip" @click="emit('add')"><Icon name="diamond" :size="15"/><sup>+</sup></button>
    <button class="icon-btn" title="复制关键帧" aria-label="复制关键帧" :disabled="keyTime===null" @click="emit('copy')"><Icon name="copy" :size="15"/></button>
    <button class="icon-btn" title="删除关键帧" aria-label="删除关键帧" :disabled="keyTime===null" @click="emit('remove')"><Icon name="trash" :size="15"/></button>
    <span class="heading-divider"/>
    <button class="icon-btn" title="缩小时间轴" aria-label="缩小时间轴" :disabled="zoom<=1" @click="zoom=Math.max(1,zoom-.5)"><Icon name="minus" :size="15"/></button>
    <button class="icon-btn" title="放大时间轴" aria-label="放大时间轴" :disabled="zoom>=4" @click="zoom=Math.min(4,zoom+.5)"><Icon name="plus" :size="15"/></button>
   </div>
  </div>
  <div v-if="!clip" class="timeline-empty">选择一个动画即可编辑关键帧。</div>
  <div v-else class="timeline-scroll">
   <div class="timeline-grid" :style="{width:zoom*100+'%','--units':subdivisions}">
    <div class="track-label ruler-label">部件 / 属性</div>
    <div class="ruler track-space" title="拖动播放头" role="slider" tabindex="0" aria-label="播放头" :aria-valuemin="0" :aria-valuemax="duration" :aria-valuenow="Math.round(time)" @keydown.left.prevent="emit('seek',time-1000/fps)" @keydown.right.prevent="emit('seek',time+1000/fps)" @pointerdown="begin($event)" @pointermove="slide" @pointerup="finish" @pointercancel="cancel">
     <span v-for="i in subdivisions+1" :key="i" class="ruler-tick" :class="{end:i===subdivisions+1}" :style="{left:percent((i-1)*duration/subdivisions)}">{{ displayTime((i-1)*duration/subdivisions) }}</span>
     <span class="playhead-cap" :style="{left:percent(time)}"/>
    </div>
    <template v-for="row in clip.tracks" :key="row.part+row.channel">
     <button class="track-label track-title" :class="{current:isActive(row)}" @click="emit('select',row)"><Icon name="diamond" :size="11"/><span>{{ row.part }}</span><small>{{ channelNames[row.channel] }}</small></button>
     <div class="track-space track-row" :class="{current:isActive(row)}" @pointerdown.self="begin($event)" @pointermove.self="slide" @pointerup.self="finish" @pointercancel="cancel">
      <span v-if="row.keys.length>1" class="key-connector" :style="{left:percent(row.keys[0].time),width:percent(row.keys.at(-1)!.time-row.keys[0].time)}"/>
      <button v-for="frame in row.keys" :key="frame.time" class="key-target" :class="{selected:isActive(row)&&frame.time===keyTime}" :style="{left:percent(cursor?.row===row && cursor.from===frame.time ? cursor.to:frame.time)}" :title="`${partNames[row.part] ?? row.part} · ${channelNames[row.channel]} · ${displayTime(frame.time)}`" :aria-label="`${row.part} ${channelNames[row.channel]} ${displayTime(frame.time)}`" @pointerdown.stop="begin($event,row,frame)" @pointermove.stop="slide" @pointerup.stop="finish" @pointercancel="cancel" @keydown.enter.prevent="emit('select',row,frame)" @keydown.space.prevent="emit('select',row,frame)"><i/></button>
      <span class="playhead" :style="{left:percent(time)}"/>
     </div>
    </template>
    <div class="track-label empty-track"/>
    <div class="track-space spare-row" @pointerdown="begin($event)" @pointermove="slide" @pointerup="finish" @pointercancel="cancel">
     <span v-if="!clip.tracks.length" class="empty-track-tip">调整部件属性，或添加一个关键帧</span>
     <span class="playhead" :style="{left:percent(time)}"/>
    </div>
   </div>
  </div>
  <div class="transport">
   <div class="button-group transport-left">
    <button class="icon-btn" aria-label="回到起点" title="回到起点" :disabled="!clip" @click="emit('seek',0)"><Icon name="first" :size="15"/></button>
    <button class="icon-btn" aria-label="上一帧" title="上一帧" :disabled="!clip" @click="emit('seek',time-1000/fps)"><Icon name="chevron" :size="15" class="back-icon"/></button>
    <button class="icon-btn primary-play" :aria-label="playing?'暂停动画':'播放动画'" :title="playing?'暂停动画':'播放动画'" :disabled="!clip" @click="emit('play')"><Icon :name="playing?'pause':'play'" :size="15"/></button>
    <button class="icon-btn" aria-label="下一帧" title="下一帧" :disabled="!clip" @click="emit('seek',time+1000/fps)"><Icon name="chevron" :size="15"/></button>
    <button class="icon-btn" aria-label="停止播放" title="停止播放" :disabled="!clip" @click="emit('seek',0)"><Icon name="stop" :size="14"/></button>
    <span class="transport-time">{{ displayTime(time) }} <i>/ {{ displayTime(duration) }}</i></span>
   </div>
   <div class="button-group transport-options">
    <button class="icon-btn" :class="{active:clip?.loop}" :aria-pressed="clip?.loop" aria-label="切换循环" title="切换循环" :disabled="!clip" @click="emit('loop')"><Icon name="loop" :size="15"/></button>
    <select :value="speed" aria-label="播放速度" @change="emit('speed',optionNumber($event))"><option v-for="n in [.25,.5,1,1.5,2]" :key="n" :value="n">{{ n }}×</option></select>
    <select :value="fps" aria-label="预览采样帧率" @change="emit('fps',optionNumber($event))"><option v-for="n in [12,24,30,60]" :key="n" :value="n">{{ n }} FPS</option></select>
   </div>
  </div>
 </section>
</template>
