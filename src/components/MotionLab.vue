<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { prepareCharacter } from '../../packages/animation-core/character'
import { gaitSpeeds, motionDefaults, validateMotion, type MotionDefinition } from '../../packages/animation-core/gait'
import { NaturalController, naturalBehaviors, type NaturalAction } from '../../packages/animation-core/natural-controller'
import { catLegs } from '../../packages/animation-core/skeleton'
import type { Point, Project } from '../../packages/animation-core/types'
import { watchPointer } from '../../packages/svg-renderer/pointer-input'
import Icon from './Icon.vue'
import Stage from './Stage.vue'
import SkeletonOverlay from './SkeletonOverlay.vue'

const props = defineProps<{ project: Project }>()
const emit = defineEmits<{ back: []; save: [settings: MotionDefinition] }>()
const setup = computed(() => prepareCharacter(props.project))
const settings = ref({ ...motionDefaults, ...props.project.motion })
const driver = shallowRef<NaturalController>()
const frame = shallowRef<ReturnType<NaturalController['sample']>>()
const trail = ref<Partial<Record<(typeof catLegs)[number], Point[]>>>({})
const stage = ref<InstanceType<typeof Stage>>()
const playing = ref(false), show = ref(false), follow = ref(false)
const targetSpeed = ref(0), playbackRate = ref(1)
const action = ref<NaturalAction>('sit')
const facing = ref<'left' | 'right'>('right')
const fault = ref('')
const elapsed = ref(0), timelineEnd = ref(0), loop = ref(false)
type Command = { time: number; speed: number } | { time: number; action: NaturalAction }
const commands: Command[] = []
let commandIndex = 0
let repeat: NaturalAction | undefined
const ground = computed(() => props.project.rig.anchor[1] - props.project.rig.offset[1])
const gaitLabels: Record<string, string> = { walk: '慢走', trot: '小跑', gallop: '快跑', idle: '站立' }
let pointer: ReturnType<typeof watchPointer> | undefined
let raf = 0, previous = 0, trailTime = -1

function reset() {
 if (!setup.value) return
 try {
  driver.value = new NaturalController(props.project, setup.value, settings.value)
  frame.value = driver.value.sample()
  targetSpeed.value = 0
  trail.value = {}
  trailTime = -1
  elapsed.value = timelineEnd.value = 0
  commands.length = 0
  commandIndex = 0
  repeat = undefined
  fault.value = ''
 } catch (error) {
  fault.value = error instanceof Error ? error.message : '运动参数无效。'
 }
}
function advance(delta: number) {
 const controller = driver.value
 if (!controller) return
 controller.setLook(pointer?.point(stage.value?.character))
 let remaining = delta
 while (commandIndex < commands.length) {
  const command = commands[commandIndex]
  const distance = Math.max(0, command.time - controller.gait.time)
  if (distance > remaining) break
  controller.advance(distance)
  remaining -= distance
  replay(controller, command)
  commandIndex++
 }
 controller.advance(remaining)
 const next = controller.sample()
 frame.value = next
 elapsed.value = controller.gait.time
 timelineEnd.value = Math.max(timelineEnd.value, elapsed.value)
 if (show.value && next.isGait && controller.gait.time - trailTime >= 30) {
  for (const leg of catLegs) {
   const target = next.motion.world[leg]
   if (target) trail.value[leg] = [...(trail.value[leg] ?? []).slice(-24), target]
  }
  trailTime = controller.gait.time
 }
}
const trace = computed(() => {
 if (!frame.value || !driver.value) return {}
 const x = driver.value!.gait.x
 return Object.fromEntries(Object.entries(trail.value).map(([id, points]) =>
  [id, points!.map(([px, py]) => [px - x, py] as Point)]))
})
function tick(now: number) {
 if (playing.value) {
  advance(previous ? Math.min(now - previous, 100) * playbackRate.value : 0)
  if (loop.value && repeat && commandIndex === commands.length && frame.value?.isGait && !frame.value.action && frame.value.weight === 1) issue({ action: repeat })
 }
 previous = now
 raf = requestAnimationFrame(tick)
}
function speed(value: number) {
 targetSpeed.value = value
 repeat = undefined
 issue({ speed: value })
 playing.value = true
}
function play() {
 if (!issue({ action: action.value })) return
 repeat = action.value
 targetSpeed.value = 0
 playing.value = true
}
function issue(input: { speed: number } | { action: NaturalAction }) {
 const controller = driver.value
 if (!controller) return false
 if ('speed' in input) controller.setSpeed(input.speed)
 else if (!controller.play(input.action)) return false
 const index = commands.findIndex(command => command.time > elapsed.value)
 if (index !== -1) commands.splice(index)
 commands.push({ time: elapsed.value, ...input })
 commandIndex = commands.length
 frame.value = controller.sample()
 return true
}
function replay(controller: NaturalController, command: Command) {
 if ('speed' in command) {
  targetSpeed.value = command.speed
  repeat = undefined
  controller.setSpeed(command.speed)
 } else {
  targetSpeed.value = 0
  repeat = command.action
  controller.play(command.action)
 }
}
function seek(time: number) {
 if (!setup.value || !driver.value) return
 playing.value = false
 const controller = new NaturalController(props.project, setup.value, driver.value.gait.settings)
 let previousCommand = 0
 targetSpeed.value = 0
 repeat = undefined
 commandIndex = 0
 for (const item of commands) {
  if (item.time > time) break
  controller.advance(item.time - previousCommand)
  replay(controller, item)
  commandIndex++
  previousCommand = item.time
 }
 controller.advance(time - previousCommand)
 driver.value = controller
 frame.value = controller.sample()
 elapsed.value = controller.gait.time
 trail.value = {}
 trailTime = -1
}
function save() {
 try {
  validateMotion(settings.value)
  emit('save', { ...settings.value })
  fault.value = ''
 } catch (error) { fault.value = (error as Error).message }
}
watch(() => props.project, project => {
 settings.value = { ...motionDefaults, ...project.motion }
 reset()
}, { immediate: true })
watch([follow, stage], ([enabled, mounted]) => {
 pointer?.dispose()
 pointer = enabled && mounted?.view ? watchPointer(mounted.view, 'element') : undefined
})
watch(show, enabled => { if (!enabled) trail.value = {} })
onMounted(() => { raf = requestAnimationFrame(tick) })
onUnmounted(() => { cancelAnimationFrame(raf); pointer?.dispose() })
</script>

<template>
 <main class="secondary-view motion-workspace">
  <section class="secondary-main">
   <div class="secondary-heading"><Icon name="spark" :size="21"/><h1>自然运动</h1><button class="text-btn outlined" @click="emit('back')">行为实验场</button></div>
   <Stage v-if="setup && frame && driver" ref="stage" :rig="project.rig" :pose="frame.pose" :facing="facing" label="自然运动画布">
    <template v-if="show && frame.isGait" #overlay>
     <SkeletonOverlay :skeleton="setup.skeleton" :frame="frame.motion.frame" :offset="project.rig.offset"
      :targets="frame.motion.targets" :contacts="frame.motion.contacts" :ground="ground" :trail="trace"
      :center="frame.motion.frame.get('Body')?.pivot" reach/>
    </template>
   </Stage>
   <p v-else>这个角色还没有骨架定义。</p>
   <div v-if="frame && driver" class="graph-readout" aria-label="当前运动状态">
    <span>状态</span><strong>{{ frame.action ? naturalBehaviors.find(item=>item.id===frame?.action)?.name : gaitLabels[frame.state] ?? frame.state }}</strong>
    <span>速度</span><strong>{{ driver.gait.speed.toFixed(1) }}</strong>
    <template v-if="show">
     <span>步态相位</span><strong>{{ frame.motion.phase.toFixed(2) }}</strong>
     <span>混合权重</span><strong>{{ frame.weight.toFixed(2) }}</strong>
     <span>接地约束</span><strong>{{ frame.isGait ? frame.motion.contacts.join(' · ') || '腾空' : '关键姿态' }}</strong>
    </template>
   </div>
  </section>
  <aside v-if="setup" class="secondary-side">
   <div class="panel-heading"><div class="heading-label"><Icon name="sliders" :size="16"/><h2>动作控制</h2></div></div>
   <div class="side-fields">
    <label class="stack">移动速度 <output>{{ targetSpeed }}</output><input type="range" min="0" max="88" :value="targetSpeed" aria-label="移动速度" @input="speed(Number(($event.target as HTMLInputElement).value))"/></label>
    <div class="behavior-buttons">
     <button v-for="(value,id) in gaitSpeeds" :key="id" class="text-btn outlined" @click="speed(value)">{{ gaitLabels[id] }}</button>
     <button class="text-btn outlined" @click="speed(0)">停下</button>
    </div>
    <label class="stack">自然动作<select v-model="action"><option v-for="item in naturalBehaviors" :key="item.id" :value="item.id">{{ item.name }}</option></select></label>
    <button class="text-btn outlined" @click="play">演示动作</button>
    <label class="stack">朝向<select v-model="facing"><option value="right">朝右</option><option value="left">朝左</option></select></label>
    <label class="stack">播放速度 <output>{{ playbackRate }}×</output><input v-model.number="playbackRate" type="range" min=".25" max="2" step=".25" aria-label="播放速度"/></label>
    <label class="stack">动作时间轴 <output>{{ elapsed }} ms</output><input type="range" min="0" :max="Math.max(10,timelineEnd)" step="10"
     :disabled="!timelineEnd" :value="elapsed" aria-label="动作时间轴" @input="seek(Number(($event.target as HTMLInputElement).value))"/></label>
    <div class="behavior-buttons">
     <button class="text-btn primary" @click="playing=!playing">{{ playing ? '暂停' : '播放' }}</button>
     <button class="text-btn outlined" :disabled="playing" @click="advance(1000/24)">下一帧</button>
     <button class="text-btn outlined" @click="reset">复位</button>
    </div>
    <label class="toggle-row"><span>循环单次动作</span><input v-model="loop" type="checkbox" class="switch"/></label>
    <label class="toggle-row"><span>跟随鼠标</span><input v-model="follow" type="checkbox" class="switch"/></label>
    <label class="toggle-row"><span>显示运动调试</span><input v-model="show" type="checkbox" class="switch"/></label>
    <details class="motion-fields">
     <summary>运动参数</summary>
     <label class="stack">步频倍率<input v-model.number="settings.frequency" type="number" min=".8" max="1.5" step=".05"/></label>
     <label class="stack">步幅倍率<input v-model.number="settings.stride" type="number" min=".55" max="1.2" step=".05"/></label>
     <label class="stack">抬脚高度倍率<input v-model.number="settings.clearance" type="number" min=".5" max="1.4" step=".05"/></label>
     <label class="stack">加速度<input v-model.number="settings.acceleration" type="number" min="20" max="250"/></label>
     <label class="stack">减速度<input v-model.number="settings.deceleration" type="number" min="20" max="250"/></label>
     <label class="stack">过渡时间（毫秒）<input :value="settings.transitionMs ?? 160" type="number" min="40" max="600" @change="settings.transitionMs=Number(($event.target as HTMLInputElement).value)"/></label>
     <label class="stack">随机种子<input v-model.number="settings.seed" type="number" min="0" max="4294967295" step="1"/></label>
     <div class="behavior-buttons"><button class="text-btn outlined" @click="reset">应用并复位</button><button class="text-btn outlined" @click="save">保存到项目</button></div>
    </details>
    <p v-if="fault" class="inline-error" role="alert">{{ fault }}</p>
   </div>
  </aside>
 </main>
</template>
