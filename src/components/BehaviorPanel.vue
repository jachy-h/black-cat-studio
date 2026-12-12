<script setup lang="ts">
import {computed,onMounted,onUnmounted,ref,watch} from 'vue'
import {Behavior,findPath} from '../../packages/animation-core/state-machine'
import {advancePointerTracking,applyPointerTracking,pointerTrackingDefaults,type PointerTrackingFrame} from '../../packages/animation-core/pointer-tracking'
import type {Edge, Pose, Project} from '../../packages/animation-core/types'
import type { Facing } from '../../packages/svg-renderer'
import {watchPointer} from '../../packages/svg-renderer/pointer-input'
import Stage from './Stage.vue'
import Icon from './Icon.vue'
const props=defineProps<{project:Project;mode:'graph'|'lab'}>()
const emit=defineEmits<{change:[from:string,to:string,data:Pick<Edge,'clip'|'condition'|'blend'>];natural:[]}>()
const graph=computed(()=>props.project.graph)
const from=ref(graph.value.initial), to=ref(graph.value.states.find(s=>s.id==='run')?.id??from.value)
const conditionTest=ref('')
const current=ref(from.value)
const next=ref('')
const route=ref<Edge[]>([])
const error=ref('')
const stateLog=ref<string[]>([])
const automatic=ref(false), running=ref(false)
const facing = ref<Facing>('right')
const trackingEnabled = ref(false)
const eyes = ref<number>(pointerTrackingDefaults.eyes)
const head = ref<number>(pointerTrackingDefaults.head)
const labStage = ref<InstanceType<typeof Stage>>()
let pointer: ReturnType<typeof watchPointer> | undefined
let trackingFrame: PointerTrackingFrame | undefined
watch([labStage, trackingEnabled], ([stage, enabled], _, onCleanup) => {
 if (!stage?.view || !enabled) return
 const input = watchPointer(stage.view, 'element')
 pointer = input
 onCleanup(() => { input.dispose(); pointer = undefined })
})
const layers=ref<string[]>([])
const selectedEdge=computed(()=>graph.value.edges.find(e=>e.from===from.value && e.to===to.value))
const clipId=ref(''), condition=ref(''), blend=ref(130)
const query=computed(()=>findPath(graph.value,from.value,to.value,new Set(conditionTest.value.split(',').map(s=>s.trim()).filter(Boolean))))
let driver=new Behavior(props.project,from.value)
const pose=ref<Pose>(driver.sample())
let raf=0, last=0, nextAuto=0, action=''
const states:Record<string,[number,number]>={idle:[315,183],sit:[315,72],lie:[501,72],sleep:[684,72],crouch:[120,183],walk:[501,183],run:[684,183],jump:[315,303],upright:[120,72]}
const coords=(id:string)=>{
 const idx=graph.value.states.findIndex(s=>s.id===id)
 return states[id] ?? [115+(idx%5)*139,300+Math.floor(idx/5)*72] as [number,number]
}
const graphHeight=computed(()=>Math.max(365,...graph.value.states.map(s=>coords(s.id)[1]+42)))
const edgePath=(edge:Edge)=>{
 const [x,y]=coords(edge.from), [tx,ty]=coords(edge.to)
 if (edge.from===edge.to) return `M ${x-12} ${y-18} C ${x-47} ${y-75} ${x+47} ${y-75} ${x+12} ${y-18}`
 const dx=tx-x, dy=ty-y
 const trim=Math.min(dx===0?Infinity:55/Math.abs(dx),dy===0?Infinity:18/Math.abs(dy))
 const offX=-dy/Math.hypot(dx,dy)*7, offY=dx/Math.hypot(dx,dy)*7
 const sx=x+dx*trim+offX, sy=y+dy*trim+offY, ex=tx-dx*trim+offX, ey=ty-dy*trim+offY
 const bend=Math.abs(dx)>310 && dy===0?12:1.8
 return `M ${sx} ${sy} Q ${(sx+ex)/2+offX*bend} ${(sy+ey)/2+offY*bend} ${ex} ${ey}`
}
const show=(state:string)=>graph.value.states.find(s=>s.id===state)?.name??state
const applyStatus=(elapsed = 0)=>{
 if (current.value!==driver.state || !stateLog.value.length) stateLog.value=[...stateLog.value.slice(-9),show(driver.state)]
 current.value=driver.state
 next.value=driver.transitioning?.to??''
 route.value=[...(driver.transitioning?[driver.transitioning]:[]),...driver.queue]
 error.value=driver.error
 const sampled = driver.sample()
 if (props.mode === 'lab' && (pointer || trackingFrame)) {
  const character = labStage.value?.character
  const target = character && pointer?.point(character)
  trackingFrame = advancePointerTracking(trackingFrame, driver, sampled, target, { eyes: eyes.value, head: head.value }, elapsed)
 }
 pose.value=applyPointerTracking(sampled, trackingFrame)
}
watch(selectedEdge,(edge)=>{
 clipId.value=edge?.clip??''; blend.value=edge?.blend??130; condition.value=edge?.condition??''
},{immediate:true})
watch(()=>props.project,(project)=>{
 driver=new Behavior(project,project.graph.states.some(s=>s.id===current.value)?current.value:project.graph.initial)
 driver.overlayIds=layers.value
 applyStatus()
})
function trigger(id:string) {
  if (!driver.trigger(id)) {error.value=driver.error;return}
  running.value=true
  applyStatus()
}
function test() {
 driver=new Behavior(props.project,from.value)
 driver.flags=new Set(conditionTest.value.split(',').map(s=>s.trim()).filter(Boolean))
 stateLog.value=[]
 trigger(to.value)
 applyStatus()
}
function behavior(id:string) {
 if (id==='wake-up') { action=''; trigger('lie');return }
 if (id==='wave'||id==='stretch') {
  action=id
  const source=id==='wave'?'sit':'idle'
  if (!driver.active && driver.state===source && driver.playAction(id)) {action='';running.value=true}
  else trigger(source)
  return
 }
 action=''
 trigger(id)
}
function overlay(id:string) {
 const clip=props.project.clips.find(c=>c.id===id)
 if (!clip) return
 if (layers.value.includes(id)) layers.value=layers.value.filter(item=>item!==id)
 else layers.value=[...layers.value.filter(item=>clip.category!=='expression'||props.project.clips.find(c=>c.id===item)?.category!=='expression'),id]
 driver.overlayIds=layers.value
 applyStatus()
}
function tick(now:number) {
 if (automatic.value && now>nextAuto) {
  const choices=graph.value.states.filter(s=>s.id!==driver.destination && findPath(graph.value,driver.destination,s.id,driver.flags))
  if (choices.length) trigger(choices[Math.floor(Math.random()*choices.length)].id)
  if (Math.random()>.25) {
   const available=['curious','happy','confused','normal'].filter(id=>props.project.clips.some(c=>c.id===id))
   if (available.length) overlay(available[Math.floor(Math.random()*available.length)])
  }
  nextAuto=now+2350+Math.random()*1300
 }
 if (running.value && last) {
  driver.advance(now-last)
  if (action && !driver.active && driver.destination===driver.state && driver.playAction(action)) action=''
  applyStatus(now-last)
 }
 last=now
 raf=requestAnimationFrame(tick)
}
onMounted(()=>{raf=requestAnimationFrame(tick);if(props.mode==='lab')running.value=true})
onUnmounted(()=>cancelAnimationFrame(raf))
const hot=(edge:Edge)=>[...route.value,...(props.mode==='graph'&&!route.value.length?(query.value??[]):[])].some(e=>e.from===edge.from&&e.to===edge.to)
</script>

<template>
 <main v-if="mode==='graph'" class="secondary-view">
  <section class="secondary-main">
   <div class="secondary-heading"><Icon name="graph" :size="21"/><div><h1>状态机</h1><p>检查动作之间的可用路径和过渡。</p></div></div>
   <div class="graph-board">
    <svg :viewBox="`0 0 815 ${graphHeight}`" role="img" aria-label="动画状态转换图">
     <defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#72737d"/></marker><marker id="activeArrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#f0b280"/></marker></defs>
     <path v-for="(edge,i) in graph.edges" :key="i" class="graph-edge" :class="{hot:hot(edge)}" :d="edgePath(edge)" :marker-end="hot(edge)?'url(#activeArrow)':'url(#arrow)'"/>
     <g v-for="state in graph.states" :key="state.id" class="graph-node" :class="{live:current===state.id, target:to===state.id, passing:next===state.id}" :transform="`translate(${coords(state.id).join(' ')})`" tabindex="0" role="button" :aria-label="'设为目标 '+state.name" @click="to=state.id" @keydown.enter="to=state.id">
      <rect x="-55" y="-18" width="110" height="36" rx="6"/>
      <text text-anchor="middle" y="4">{{state.name}}</text>
     </g>
    </svg>
   </div>
   <div class="graph-readout"><span>当前状态</span><strong>{{show(current)}}</strong><template v-if="next"><Icon name="arrow" :size="14"/><strong>{{show(next)}}</strong></template><span class="heading-divider"/><span>测试路径</span><strong>{{query ? [show(from),...query.map(e=>show(e.to))].join(' → ') : '没有可用路径'}}</strong></div>
   <div v-if="error" class="inline-error" role="alert">{{error}}</div>
   <div class="graph-preview"><Stage :rig="project.rig" :pose="pose" clean bg="checker"/><div><strong>过渡预览</strong><p>{{stateLog.length?stateLog.join(' → '):'点击测试转换查看播放结果。'}}</p></div></div>
  </section>
  <aside class="secondary-side">
   <div class="panel-heading"><div class="heading-label"><Icon name="sliders" :size="16"/><h2>转换设置</h2></div></div>
   <div class="side-fields">
    <label class="stack">起始状态<select v-model="from"><option v-for="s in graph.states" :key="s.id" :value="s.id">{{s.name}}</option></select></label>
    <label class="stack">目标状态<select v-model="to"><option v-for="s in graph.states" :key="s.id" :value="s.id">{{s.name}}</option></select></label>
    <label class="stack">过渡动画<select v-model="clipId"><option value="">自动混合</option><option v-for="clip in project.clips.filter(c=>c.category==='transition')" :key="clip.id" :value="clip.id">{{clip.name}}</option></select></label>
    <label class="stack">混合时长（毫秒）<input type="number" v-model.number="blend" min="0" max="10000" step="10"/></label>
    <label class="stack">转换条件<input v-model.trim="condition" placeholder="留空表示直接可用"/></label>
    <button class="text-btn outlined" :disabled="from===to || !Number.isFinite(blend) || blend<0 || blend>10000" @click="emit('change',from,to,{clip:clipId||undefined,condition,blend})">{{selectedEdge?'更新过渡':'添加过渡'}}</button>
    <label class="stack condition-test">测试条件标记<input v-model="conditionTest" placeholder="多个标记用逗号分隔"/></label>
    <button class="text-btn primary" @click="test"><Icon name="play" :size="14"/>测试转换</button>
   </div>
  </aside>
 </main>
 <main v-else class="secondary-view">
  <section class="secondary-main lab-main">
   <div class="secondary-heading"><Icon name="spark" :size="21"/><div><h1>行为实验场</h1><p>连续触发动作，观察转场、中断和表情叠加。</p></div><button class="text-btn outlined" @click="emit('natural')">自然运动</button></div>
   <div class="lab-stage"><Stage ref="labStage" :rig="project.rig" :pose="pose" :facing="facing" :guides="true"/></div>
   <div class="graph-readout"><span>当前状态</span><strong>{{show(current)}}</strong><template v-if="next"><Icon name="arrow" :size="14"/><strong>{{show(next)}}</strong></template><span class="heading-divider"/><span>最近状态</span><strong>{{stateLog.join(' → ')||show(current)}}</strong></div>
   <div v-if="error" class="inline-error" role="alert">{{error}}</div>
  </section>
  <aside class="secondary-side">
   <div class="panel-heading"><div class="heading-label"><Icon name="play" :size="16"/><h2>触发行为</h2></div></div>
   <div class="side-fields">
    <label class="stack">朝向
     <select v-model="facing">
      <option value="left">朝左</option>
      <option value="right">朝右</option>
     </select>
    </label>
    <div class="behavior-buttons"><button v-for="s in graph.states" :key="s.id" class="text-btn outlined" :class="{active:s.id===current}" @click="behavior(s.id)">{{s.name}}</button>
     <button v-for="[id,name] in [['wake-up','WakeUp'],['stretch','Stretch'],['wave','Wave']]" :key="id" class="text-btn outlined" :disabled="!project.clips.some(c=>c.id===id)" @click="behavior(id)">{{name}}</button>
    </div>
    <label class="toggle-row auto-switch"><span><Icon name="loop" :size="15"/>自动演出</span><input type="checkbox" class="switch" v-model="automatic"/></label>
    <div class="tracking-settings">
     <label class="toggle-row"><span>跟随鼠标</span><input v-model="trackingEnabled" type="checkbox" class="switch"/></label>
     <label v-if="trackingEnabled" class="tracking-strength">
      <span>眼睛强度</span><span aria-hidden="true">{{ Math.round(eyes * 100) }}%</span>
      <input v-model.number="eyes" type="range" min="0" max="1" step="0.05" aria-label="眼睛强度" :aria-valuetext="Math.round(eyes * 100) + '%'"/>
     </label>
     <label v-if="trackingEnabled" class="tracking-strength">
      <span>头部强度</span><span aria-hidden="true">{{ Math.round(head * 100) }}%</span>
      <input v-model.number="head" type="range" min="0" max="1" step="0.05" aria-label="头部强度" :aria-valuetext="Math.round(head * 100) + '%'"/>
     </label>
    </div>
    <h3>局部动作与表情</h3>
    <div class="behavior-buttons"><button v-for="clip in project.clips.filter(c=>c.layer>1)" :key="clip.id" class="text-btn outlined" :class="{active:layers.includes(clip.id)}" :aria-pressed="layers.includes(clip.id)" :disabled="clip.startPose==='run'&&current!=='run'" @click="overlay(clip.id)">{{clip.name}}</button></div>
   </div>
  </aside>
 </main>
</template>
