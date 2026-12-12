import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { applyLayers, clamp, resolvePose, sampleTrack } from '../packages/animation-core/sampling'
import type { Category, Channel, Clip, Ease, Key, Patch, Point, PoseAsset, Project, Track, Value } from '../packages/animation-core/types'
import { clone, validValue, validate } from './files'
import { defaultProject, upgradeBundledClips } from './project'
import type { TransformChannel, TransformValues } from './transform'

const storage = 'black-cat-studio-project-v1'
const priorities = { loop:1,action:1,transition:1,local:2,expression:3,effect:4 } as const
export const categories = [
  {id:'pose',name:'基础姿态',icon:'layers'}, {id:'loop',name:'循环动画',icon:'loop'}, {id:'action',name:'单次动画',icon:'pulse'},
  {id:'transition',name:'过渡动画',icon:'arrow'}, {id:'local',name:'局部动作',icon:'sliders'},
  {id:'expression',name:'表情',icon:'eye'}, {id:'effect',name:'特效',icon:'spark'},
] as const
export const channelNames: Record<Channel,string> = {position:'位置',rotation:'旋转',scale:'缩放',opacity:'不透明度',visibility:'可见性',path:'路径',controlPoints:'控制点',pivot:'旋转中心',z:'图层顺序'}
export const partNames: Record<string,string> = {
 Root:'根节点', Body:'身体', Head:'头部', Tail:'尾巴', EarLeft:'近耳', EarRight:'远耳',
 EyeLeft:'近眼', EyeRight:'远眼', PupilLeft:'近侧瞳孔', PupilRight:'远侧瞳孔', EyeHighlights:'近眼高光', EyeHighlightRight:'远眼高光',
 FrontLegNear:'近侧前腿', FrontLegFar:'远侧前腿', HindLegNear:'近侧后腿', HindLegFar:'远侧后腿', Effects:'特效组', Star:'星星', PushCrate:'推物道具',
}
const keyAt = (track: Track, key: Key) => {
 const index=track.keys.findIndex(k=>k.time===key.time)
 if (index<0) track.keys.push(key)
 else track.keys[index]=key
 track.keys.sort((a,b)=>a.time-b.time)
}

function initial() {
 try {
   const saved=localStorage.getItem(storage)
   if (saved) return upgradeBundledClips(validate(JSON.parse(saved)))
 } catch { /* Start with the bundled project if the saved file is unreadable. */ }
 return clone(defaultProject)
}

type CanvasEdit = { part: string; values: TransformValues }
const axes = (value:number|Point) => typeof value==='number' ? [value] : value
const restoreShape = (value: number[], original: number|Point) => typeof original==='number' ? value[0] : value as Point

export function useEditor() {
 const project = ref<Project>(initial())
 const previous = shallowRef<Project[]>([]), next = shallowRef<Project[]>([])
 const asset = ref(project.value.clips.find(c=>c.id==='idle')?.id ?? project.value.poses[0]?.id ?? '')
 const selectedPart=ref('Body')
 const selectedChannel=ref<Channel>('scale')
 const selectedKey=ref<number|null>(null)
 const time=ref(0), fps=ref(24), speed=ref(1), playing=ref(false)
 const overlayIds=ref<string[]>([])
 const notice=ref(''), dirty=ref(false)
 const mode = ref<'editor'|'reference'|'rig'|'graph'|'lab'|'motion'>('editor')
 let toastTimer: ReturnType<typeof setTimeout>
 let handle=0, last=0, elapsed=0
 const clip=computed(()=>project.value.clips.find(c=>c.id===asset.value))
 const poseAsset=computed(()=>project.value.poses.find(p=>p.id===asset.value))
 const duration=computed(()=>clip.value?.duration ?? 1000)
 const track=computed(()=>clip.value?.tracks.find(t=>t.part===selectedPart.value && t.channel===selectedChannel.value))
 const key=computed(()=>track.value?.keys.find(k=>k.time===selectedKey.value))
 const basePose=computed(()=>clip.value?.startPose ?? poseAsset.value?.id ?? project.value.poses[0]?.id ?? '')
 const canvasPreview=shallowRef<CanvasEdit>()
 let canvasDrag: {part:string; channel:TransformChannel; bases:TransformValues; influence:TransformValues} | undefined
 const output=(at:number,edit?:CanvasEdit,includeOverlays=true)=>{
   const base=resolvePose(project.value,basePose.value)
   let selected=clip.value
   if (edit && selected) {
     const tracks=selected.tracks.filter(row=>row.part!==edit.part || !(row.channel in edit.values))
     for (const [channel,value] of Object.entries(edit.values) as [TransformChannel,Value][]) {
       const existing=selected.tracks.find(row=>row.part===edit.part&&row.channel===channel)
       tracks.push({part:edit.part,channel,blend:existing?.blend,keys:[{time:at,value,ease:'linear'}]})
     }
     selected={...selected,tracks}
   } else if (edit) Object.assign(base[edit.part],edit.values)
   const layers = [
     ...(selected ? [{clip:selected,time:at,wrap:false}] : []),
     ...(includeOverlays ? overlayIds.value.flatMap(id=>{
       const layer=project.value.clips.find(c=>c.id===id)
       return layer && (layer.startPose !== 'run' || basePose.value==='run') ? [{clip:layer,time:at}] : []
     }) : []),
   ]
   return applyLayers(base,layers)
 }
 const pose=computed(()=>output(time.value,canvasPreview.value))
 function toast(message:string) {
   notice.value=message
   clearTimeout(toastTimer)
   toastTimer=setTimeout(()=>notice.value='',3400)
 }
 function commit(change:(draft:Project)=>void) {
   const before=clone(project.value)
   const draft=clone(before)
   change(draft)
   previous.value=[...previous.value.slice(-49),before]
   next.value=[]
   project.value=draft
   dirty.value=true
 }
 function undo() {
   const item=previous.value.at(-1)
   if (!item) return
   next.value=[clone(project.value),...next.value]; previous.value=previous.value.slice(0,-1)
   project.value=item; dirty.value=true
   repair()
 }
 function redo() {
   const [item,...rest]=next.value
   if (!item) return
   previous.value=[...previous.value,clone(project.value)]; next.value=rest
   project.value=item; dirty.value=true
   repair()
 }
 function repair() {
   if (!clip.value && !poseAsset.value) choose(project.value.clips[0]?.id ?? project.value.poses[0]?.id ?? '')
   if (!project.value.rig.parts.some(part=>part.id===selectedPart.value)) selectedPart.value=project.value.rig.parts[0]?.id ?? ''
   seek(time.value)
 }
 function save() {
   try {
     localStorage.setItem(storage,JSON.stringify(project.value))
     dirty.value=false
     toast('项目已保存到当前浏览器')
   } catch { toast('浏览器存储已满，请导出项目 JSON。') }
 }
 function seek(to:number) {
   cancelTransform()
   playing.value=false
   time.value=elapsed=clamp(to,0,duration.value)
   selectedKey.value=null
 }
 function choose(id:string) {
   asset.value=id; seek(0)
   const first=clip.value?.tracks[0]
   if (first) {
     selectedPart.value=first.part
     selectedChannel.value=first.channel
   } else selectedPart.value=project.value.rig.parts.some(p=>p.id==='Body') ? 'Body' : project.value.rig.parts[0]?.id ?? ''
   if (mode.value !== 'editor') mode.value='editor'
 }
 function selectPart(id:string) {
   cancelTransform()
   selectedPart.value=id
   selectedKey.value=null
   selectedChannel.value=clip.value?.tracks.find(t=>t.part===id)?.channel ?? 'position'
 }
 function selectTrack(row:Track, current?:Key) {
   selectedPart.value=row.part; selectedChannel.value=row.channel
   if (current) seek(current.time)
   selectedKey.value=current?.time ?? null
 }
 function toggle() {
   cancelTransform()
   if (!clip.value) return
   if (playing.value) { playing.value=false; return }
   elapsed=time.value>=duration.value ? 0 : time.value
   last=performance.now(); playing.value=true; selectedKey.value=null
 }
 function tick(now:number) {
   if (playing.value && clip.value && mode.value==='editor') {
     elapsed += Math.max(0,now-last)*speed.value
     if (elapsed >= duration.value) {
       if (clip.value.loop) elapsed %= duration.value
       else { elapsed=duration.value; playing.value=false }
     }
     const sample=1000/fps.value
     time.value=playing.value ? Math.floor(elapsed/sample)*sample : elapsed
   }
   last=now
   handle=requestAnimationFrame(tick)
 }
 onMounted(()=>{handle=requestAnimationFrame(tick)})
 onUnmounted(()=>{cancelAnimationFrame(handle);clearTimeout(toastTimer)})

 function modifyClip(change:(draft:Clip)=>void) {
   const id=clip.value?.id
   if (id) commit(draft=>change(draft.clips.find(c=>c.id===id)!))
 }
 function field(channel:Channel, part=selectedPart.value): Value|undefined {
   const preview=canvasPreview.value
   if (preview?.part===part && channel in preview.values) return preview.values[channel as TransformChannel]
   const row=clip.value?.tracks.find(t=>t.part===part && t.channel===channel)
   const sampled=row && sampleTrack(row,time.value)
   if (sampled!==undefined) return sampled
   if ((row?.blend ?? clip.value?.blend)==='add') {
     if (channel==='scale') return [1,1]
     if (channel==='position' || channel==='pivot') return [0,0]
     if (channel==='rotation' || channel==='opacity' || channel==='z') return 0
     if (channel==='controlPoints' && pose.value[part]?.controlPoints) return [[0,0],[0,0],[0,0],[0,0]]
   }
   return (overlayIds.value.length ? output(time.value,undefined,false) : pose.value)[part]?.[channel]
 }
 function writeFields(part:string, values:Patch, channel:Channel) {
   const entries=Object.entries(values) as [Channel, Value][]
   if (!entries.length || entries.some(([id,value])=>!validValue(id,value))) return
   selectedChannel.value=channel
   if (poseAsset.value) {
     const id=asset.value
     commit(draft=>{
       const pose=draft.poses.find(p=>p.id===id)!
       Object.assign(pose.parts[part] ??= {},values)
     })
     return
   }
   const stamp=Math.round(time.value)
   modifyClip(draft=>{
     for (const [id,value] of entries) {
       const row=draft.tracks.find(t=>t.part===part && t.channel===id)
       if (row) keyAt(row,{time:stamp,value:clone(value),ease:row.keys.find(k=>k.time===stamp)?.ease ?? 'inOut'})
       else draft.tracks.push({part,channel:id,keys:[{time:stamp,value:clone(value),ease:'inOut'}]})
     }
   })
   selectedKey.value=stamp
 }
 function setField(channel:Channel,value:Value,part=selectedPart.value) {
   if (!validValue(channel,value)) { toast('属性格式无效'); return }
   writeFields(part,{[channel]:value},channel)
 }
 function cancelTransform() {
   canvasDrag=undefined
   canvasPreview.value=undefined
 }
 function beginTransform(part:string,channel:TransformChannel) {
   cancelTransform()
   playing.value=false
   const channels:TransformChannel[]=channel==='pivot' ? ['pivot','position'] : [channel]
   const bases:TransformValues={}, influence:TransformValues={}
   for (const id of channels) {
     const base=field(id,part) as number | Point
     bases[id]=base
     // Transform channels are affine in their authored value, including layer weights.
     const sample=(n:number)=>axes(output(time.value,{part,values:{[id]:typeof base==='number'?n:[n,n]}})[part][id] as number|Point)
     const low=sample(0)
     influence[id]=restoreShape(sample(1).map((value,index)=>value-low[index]),base)
   }
   canvasDrag={part,channel,bases,influence}
 }
 function previewTransform(deltas:TransformValues) {
   if (!canvasDrag) return
   const {part,bases,influence}=canvasDrag
   const values:TransformValues={}
   for (const [id,delta] of Object.entries(deltas) as [TransformChannel,number|Point][]) {
     const differences=axes(delta)
     if (differences.every(value=>Math.abs(value)<.0001)) continue
     const base=bases[id]!
     const factors=axes(influence[id]!)
     if (differences.some((value,i)=>Math.abs(value)>.0001 && Math.abs(factors[i])<.0001)) {
       canvasPreview.value=undefined
       return
     }
     values[id]=restoreShape(axes(base).map((value,i)=>Math.abs(differences[i])<.0001?value:value+differences[i]/factors[i]),base)
   }
   canvasPreview.value=Object.keys(values).length ? {part,values} : undefined
 }
 function endTransform() {
   const edit=canvasPreview.value
   const channel=canvasDrag?.channel
   cancelTransform()
   if (edit && channel) writeFields(edit.part,edit.values,channel)
 }
 function deleteKey() {
   const stamp=selectedKey.value, part=selectedPart.value, channel=selectedChannel.value
   modifyClip(draft=>{
     const row=draft.tracks.find(t=>t.part===part && t.channel===channel)
     if (row) row.keys=row.keys.filter(k=>k.time!==stamp)
   })
   selectedKey.value=null
 }
 function duplicateKey() {
   if (!key.value) return
   const target=Math.round(Math.min(duration.value,key.value.time+1000/fps.value))
   if (target===key.value.time || track.value?.keys.some(k=>k.time===target)) { toast('下一帧已有关键帧或超出动画范围');return }
   const copy={...clone(key.value),time:target}
   const {part,channel}=track.value!
   modifyClip(draft=>keyAt(draft.tracks.find(row=>row.part===part&&row.channel===channel)!,copy))
   seek(target)
   selectedKey.value=target
 }
 function moveKey(row:Track,from:number,to:number) {
   if (from===to) return
   if (row.keys.some(k=>k.time===to)) { toast('该时间已有关键帧'); return }
   modifyClip(draft=>{
     const target=draft.tracks.find(t=>t.part===row.part && t.channel===row.channel)!
     const moved=target.keys.find(k=>k.time===from)
     if (moved) {
       moved.time=to
       target.keys.sort((a,b)=>a.time-b.time)
     }
   })
   const latest=clip.value?.tracks.find(t=>t.part===row.part&&t.channel===row.channel)
   if (latest) selectTrack(latest,latest.keys.find(k=>k.time===to))
 }
 function setEase(curve:Ease) {
   modifyClip(draft=>{
     const row=draft.tracks.find(t=>t.part===selectedPart.value&&t.channel===selectedChannel.value)
     const frame=row?.keys.find(k=>k.time===selectedKey.value)
     if (frame) frame.ease=curve
   })
 }
 function resize(value:number) {
   if (!Number.isFinite(value)) return
   const size=Math.round(clamp(value,100,600000))
   const ratio=size/duration.value
   modifyClip(draft=>{
     draft.duration=size
     for (const row of draft.tracks) for (const k of row.keys) k.time *= ratio
     draft.events=draft.events.map(e=>({...e,time:e.time*ratio}))
     draft.interruptAt=draft.interruptAt.map(t=>t*ratio)
   })
   seek(time.value*ratio)
 }
 function upsert(name:string, category:Category|'pose', action:'create'|'rename'|'duplicate') {
   const clean=name.trim()
   if (!clean) return
   const prefix=clean.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'')
   const base=/^[a-z]/.test(prefix) && !['constructor','prototype'].includes(prefix)?prefix:'asset'
   let id = base, index=2
   const list=[...project.value.clips,...project.value.poses]
   while (list.some(asset=>asset.id===id)) id=`${base}-${index++}`
   const from=clip.value ?? poseAsset.value
   commit(draft=>{
     if (action==='rename' && from) {
       const target=[...draft.clips,...draft.poses].find(a=>a.id===from.id)!
       target.name=clean
     } else if (category==='pose') {
       const source=action==='duplicate' ? poseAsset.value?.parts : undefined
       draft.poses.push({id,name:clean,parts:source?clone(source):{}})
     } else if (action==='duplicate' && clip.value) {
       draft.clips.push({...clone(clip.value),id,name:clean})
     } else {
       const pose=draft.poses[0]?.id ?? 'stand'
       draft.clips.push({id,name:clean,category,duration:1000,loop:category==='loop',startPose:pose,endPose:pose,layer:priorities[category],blend:'replace',weight:1,priority:0,interrupt:'immediate',interruptAt:[],events:[],tracks:[]})
     }
   })
   if (action!=='rename') choose(id)
 }
 function removeAsset() {
   const id=asset.value
   if (poseAsset.value && (project.value.clips.some(c=>c.startPose===id||c.endPose===id) || project.value.graph.states.some(s=>s.pose===id))) {
     toast('该姿态正用于动画或状态，请先更改引用。'); return
   }
   commit(draft=>{
     draft.poses=draft.poses.filter(p=>p.id!==id)
     draft.clips=draft.clips.filter(c=>c.id!==id)
     for (const state of draft.graph.states) {
       if (state.clip===id) delete state.clip
       if (state.layers) state.layers=state.layers.filter(layer=>layer!==id)
     }
     for (const edge of draft.graph.edges) if (edge.clip===id) delete edge.clip
   })
   choose(project.value.clips[0]?.id ?? project.value.poses[0]?.id ?? '')
   toast('已删除资产，可撤销')
 }
 function replaceProject(value:Project) {
   const updated=validate(value)
   commit(draft=>{
     Object.assign(draft, updated)
     draft.reference=updated.reference
     draft.character=updated.character
     draft.motion=updated.motion
   })
   repair()
 }
 function importData(value:Project|Clip|PoseAsset|Project['graph']) {
   const draft=clone(project.value)
   if ('version' in value) { replaceProject(value); return }
   if ('states' in value) draft.graph=value
   else if ('tracks' in value) draft.clips=[...draft.clips.filter(c=>c.id!==value.id),value]
   else if ('parts' in value) draft.poses=[...draft.poses.filter(p=>p.id!==value.id),value]
   else throw new Error('无法识别 JSON 资产。')
   replaceProject(draft)
   if ('id' in value) choose(value.id)
 }
 return {project,previous,next,asset,selectedPart,selectedChannel,selectedKey,time,fps,speed,playing,overlayIds,notice,dirty,mode,clip,poseAsset,duration,track,key,basePose,pose,output,beginTransform,previewTransform,endTransform,cancelTransform,toast,commit,undo,redo,save,seek,choose,selectPart,selectTrack,toggle,modifyClip,field,setField,deleteKey,duplicateKey,moveKey,setEase,resize,upsert,removeAsset,replaceProject,importData}
}
