<script setup lang="ts">
import {computed,nextTick,onMounted,onUnmounted,ref,watch} from 'vue'
import {applyLayers,clamp,resolvePose} from '../packages/animation-core/sampling'
import {characterFor,resolveAnatomy,restPose} from '../packages/animation-core/anatomy'
import type {Category, Clip, Edge, Value} from '../packages/animation-core/types'
import {categories,useEditor} from './editor'
import {clone, download, editableSvg, exportFrames, framePng, importRig, json} from './files'
import {svgDocument} from '../packages/svg-renderer'
import Icon from './components/Icon.vue'
import Stage from './components/Stage.vue'
import Timeline from './components/Timeline.vue'
import Inspector from './components/Inspector.vue'
import BehaviorPanel from './components/BehaviorPanel.vue'
import AnatomyInspector from './components/AnatomyInspector.vue'
import SkeletonStudio from './components/SkeletonStudio.vue'
import MotionLab from './components/MotionLab.vue'

const editor=useEditor()
const {project,previous,next,asset,selectedPart,selectedChannel,selectedKey,time,fps,speed,playing,overlayIds,notice,dirty,mode,clip,poseAsset,track,key,basePose,pose,output,beginTransform,previewTransform,endTransform,cancelTransform,toast,commit,undo,redo,save,seek,choose,selectPart,selectTrack,toggle,modifyClip,field,setField,deleteKey,duplicateKey,moveKey,setEase,resize,upsert,removeAsset,replaceProject,importData}=editor
const views=[
 {id:'editor',name:'动画工作台',icon:'edit'},{id:'reference',name:'角色对照',icon:'image'},{id:'rig',name:'骨骼与姿态',icon:'layers'},{id:'graph',name:'状态机',icon:'graph'},{id:'lab',name:'行为实验场',icon:'spark'},
] as const
const startView=new URLSearchParams(location.search).get('view')
if (startView==='motion' || views.some(view=>view.id===startView)) mode.value=startView as typeof mode.value
watch(mode,value=>{
 if(value!=='editor') playing.value=false
 const url=new URL(location.href)
 if (value==='editor') url.searchParams.delete('view')
 else url.searchParams.set('view',value)
 history.replaceState(null,'',url)
})
const search=ref('')
const expanded=ref<string[]>(['loop'])
const category=ref<Category|'pose'>('loop')
const groups=computed(()=>categories.map(group=>{
 const items=group.id==='pose'?project.value.poses:project.value.clips.filter(c=>c.category===group.id)
 const query=search.value.trim().toLowerCase()
 return {...group, count:items.length,items:items.filter(item=>!query || (item.name+' '+item.id).toLowerCase().includes(query))}
}))
const matching=computed(()=>groups.value.some(g=>g.items.length))
const activeName=computed(()=>clip.value?.name??poseAsset.value?.name??'角色')
const showGuides=ref(true), bones=ref(false), onion=ref(false), showRef=ref(false), clean=ref(false)
const bg=ref('checker'), zoom=ref(1), tool=ref('select')
const transformTools=[
 {id:'position',name:'移动部件',icon:'move'},
 {id:'scale',name:'缩放部件',icon:'scale'},
 {id:'rotation',name:'旋转部件',icon:'rotate'},
 {id:'pivot',name:'移动旋转中心',icon:'cross'},
]
const importedReference=computed(()=>project.value.reference??'')
const refOpacity=ref(.48)
const stageWrap=ref<HTMLElement>()
const referenceFrame=ref('stand'), compare=ref(true)
const anatomyView=ref(false), anatomySelection=ref('Body')
const anatomyRegions=computed(()=>{
 const character=characterFor(project.value)
 return character ? resolveAnatomy(project.value.rig,character.anatomy) : []
})
const selectedRegion=computed(()=>anatomyView.value
 ? anatomyRegions.value.find(item=>item.region.id===anatomySelection.value) ?? anatomyRegions.value[0]
 : undefined)
watch(referenceFrame,id=>{ if(id!=='stand') anatomyView.value=false })
function toggleAnatomy() {
 if (anatomyView.value) referenceFrame.value='stand'
}
function selectRegionByPart(part:string) {
 if (!anatomyView.value) return
 const region=anatomyRegions.value.find(item=>item.region.id===part && item.region.part===part)
 if (region) anatomySelection.value=region.region.id
}
const refPresets=[{id:'stand',name:'站立'},{id:'sit',name:'坐姿'},{id:'lie',name:'趴卧'},{id:'curl',name:'蜷缩'},{id:'run',name:'奔跑'}]
const refId=(id:string)=>id==='curl'?'sleep':id
const assetBase=import.meta.env.BASE_URL
const referenceUrl=(id:string)=>`${assetBase}assets/references/${refId(id)}.png`
const alignedRef=computed(()=>refPresets.some(item=>item.id===basePose.value)?basePose.value:'stand')
const referenceFile=computed(()=>importedReference.value||referenceUrl(alignedRef.value))
const comparisonRig=computed(()=>selectedRegion.value ? restPose(project.value.rig) : resolvePose(project.value,referenceFrame.value))
const comparisonPose=computed(()=>referenceFrame.value==='curl'
  ? applyLayers(comparisonRig.value,project.value.clips.filter(c=>c.id==='sleepy').map(clip=>({clip,time:0})))
  : comparisonRig.value)
const ghosts=computed(()=>{
 if (!onion.value || !clip.value) return []
 const stamps=[...new Set((track.value?.keys.length?[track.value]:clip.value.tracks).flatMap(t=>t.keys.map(k=>k.time)))].sort((a,b)=>a-b)
 const prev=stamps.filter(t=>t<time.value).at(-1)
 const after=stamps.find(t=>t>time.value)
 return [prev,after].flatMap(t=>t===undefined?[]:[output(t)])
})
const importInput=ref<HTMLInputElement>()
const nameDialog=ref<HTMLDialogElement>(), exportDialog=ref<HTMLDialogElement>()
const draftName=ref(''), draftType=ref<Category|'pose'>('loop'), assetAction=ref<'create'|'rename'|'duplicate'>('create')
const exportKind=ref('svg'), exportFps=ref(24), exportScale=ref(2), exportCols=ref(5), exportRows=ref(0), exportProgress=ref(''), exportError=ref('')
const exportKinds=computed(()=>[
 {id:'svg',name:'当前帧 SVG'},{id:'rig',name:'可编辑 SVG 母版'},{id:'png',name:'单帧透明 PNG'},
 {id:'sequence',name:'PNG 序列 + 帧数据（ZIP）',disabled:!clip.value},{id:'sheet',name:'Sprite Sheet + 帧数据（ZIP）',disabled:!clip.value},
 {id:'asset',name:'当前动画 / 姿态 JSON',disabled:!clip.value&&!poseAsset.value},{id:'graph',name:'状态机 JSON'},{id:'project',name:'完整项目 JSON'},
])
const exportBusy=ref(false)
function toggleCategory(id:Category|'pose') {
 category.value=id
 expanded.value=expanded.value.includes(id)?expanded.value.filter(x=>x!==id):[...expanded.value,id]
}
function switchAsset(id:string,group:Category|'pose') {
 category.value=group
 choose(id)
}
function nameAsset(action:'create'|'rename'|'duplicate') {
 assetAction.value=action
 draftType.value=action==='create'?category.value:clip.value?.category??'pose'
 draftName.value=action==='rename'?activeName.value:action==='duplicate'?activeName.value+' 副本':''
 nameDialog.value?.showModal()
}
function submitName() {
 upsert(draftName.value,draftType.value,assetAction.value)
 if(!expanded.value.includes(draftType.value))expanded.value=[...expanded.value,draftType.value]
 nameDialog.value?.close()
}
function addFrame() {
 const value=field(selectedChannel.value)
 if (value===undefined) {toast('此部件没有该属性，请选择其他属性通道。');return}
 setField(selectedChannel.value,clone(value))
}
function toggleLayer(id:string) {
 const item=project.value.clips.find(c=>c.id===id)
 if (item?.startPose==='run' && basePose.value!=='run') {toast('高速特效只能叠加到跑姿。');return}
 overlayIds.value=overlayIds.value.includes(id)?overlayIds.value.filter(v=>v!==id):[...overlayIds.value,id]
}
function editClip<K extends keyof Clip>(key:K,value:Clip[K]) {
 modifyClip(draft=>{draft[key]=value})
}
function changeEdge(from:string,to:string,changes:Pick<Edge,'clip'|'condition'|'blend'>) {
 commit(draft=>{
  const edge=draft.graph.edges.find(edge=>edge.from===from&&edge.to===to)
  if (edge) Object.assign(edge,changes)
  else draft.graph.edges.push({from,to,...changes})
 })
 toast('已保存过渡设置')
}
function fileData(file:File) {
 return new Promise<string>((resolve,reject)=>{
  const reader=new FileReader()
  reader.onload=()=>resolve(String(reader.result))
  reader.onerror=reject
  reader.readAsDataURL(file)
 })
}
async function importSelected(event:Event) {
 const input=event.target as HTMLInputElement
 const file=input.files?.[0]
 input.value=''
 if (!file) return
 try {
  if (/\.(png|webp|jpe?g)$/i.test(file.name)) {
   const path=await fileData(file)
   const img=new Image()
   img.src=path
   await img.decode()
   commit(draft=>{draft.reference=path})
   showRef.value=true
   toast('参考图已添加')
   return
  }
  const text=await file.text()
  if (/\.svg$/i.test(file.name)) {
   const rig=importRig(text,project.value.rig)
   replaceProject({...clone(project.value),rig})
  } else importData(JSON.parse(text))
  toast('资产已导入，可撤销')
 } catch (error) {toast(error instanceof Error ? error.message : '打开文件失败。')}
}
function showExport() {
 exportProgress.value=''; exportError.value=''
 if(exportKinds.value.find(option=>option.id===exportKind.value)?.disabled) exportKind.value='svg'
 exportDialog.value?.showModal()
}
async function doExport() {
 exportBusy.value=true
 exportError.value=''
 const current=clone(project.value), frame=clone(pose.value), currentClip=clip.value && clone(clip.value)
 const scale=clamp(Math.round(exportScale.value)||1,1,4)
 const columns=clamp(Math.round(exportCols.value)||1,1,24)
 const rows=clamp(Math.round(exportRows.value)||0,0,80)
 const id=currentClip?.id??poseAsset.value?.id??current.rig.id
 try {
  switch(exportKind.value) {
   case 'svg':download(svgDocument(current.rig,frame),id+'.svg','image/svg+xml');break
   case 'rig':download(editableSvg(current.rig,resolvePose(current,current.poses.find(p=>p.id==='stand')?.id??current.poses[0].id)),current.rig.id+'-rig.svg','image/svg+xml');break
   case 'png':download(await framePng(current.rig,frame,scale),id+'.png');break
   case 'asset':download(json(currentClip??poseAsset.value),id+'.json');break
   case 'graph':download(json(current.graph),'state-machine.json');break
   case 'project':download(json(current),'black-cat-project.json');break
   default:
    if (!currentClip) throw new Error('先选择一个动画。')
    const overlays=current.clips.filter(layer=>overlayIds.value.includes(layer.id) && (layer.startPose!=='run'||currentClip.startPose==='run'))
    download(await exportFrames(current,currentClip,exportFps.value,scale,columns,exportKind.value==='sheet',(done,total)=>exportProgress.value=`正在绘制 ${done} / ${total} 帧`,overlays,rows),`${id}-${exportKind.value}.zip`)
  }
  exportDialog.value?.close()
  toast('导出文件已生成')
 } catch(error) {exportError.value=error instanceof Error?error.message:'无法导出文件。'}
 finally {exportBusy.value=false;exportProgress.value=''}
}
async function fullscreen() {
 if (document.fullscreenElement) {await document.exitFullscreen();return}
 clean.value=true
 await nextTick()
 try {await stageWrap.value?.requestFullscreen()} catch {toast('已进入纯净预览，请用预览按钮返回。')}
}
function closePreview() {
 if (document.fullscreenElement) void document.exitFullscreen()
 else clean.value=false
}
function onFullscreen() {if (!document.fullscreenElement) clean.value=false}
function keyboard(event:KeyboardEvent) {
 if (nameDialog.value?.open||exportDialog.value?.open) return
 if (event.key==='Escape' && mode.value==='editor') { cancelTransform();clean.value=false;return }
 if (event.metaKey||event.ctrlKey) {
  if(event.key.toLowerCase()==='s'){event.preventDefault();save()}
  if(!/INPUT|TEXTAREA/.test((event.target as HTMLElement).tagName)&&event.key.toLowerCase()==='z'){event.preventDefault();if(event.shiftKey)redo();else undo()}
  return
 }
 if (/INPUT|TEXTAREA|SELECT|BUTTON/.test((event.target as HTMLElement).tagName)||mode.value!=='editor') return
 if (event.code==='Space') {event.preventDefault();toggle()}
 if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();seek(time.value+(event.key==='ArrowLeft'?-1:1)*1000/fps.value)}
}
onMounted(()=>{window.addEventListener('keydown',keyboard);document.addEventListener('fullscreenchange',onFullscreen)})
onUnmounted(()=>{window.removeEventListener('keydown',keyboard);document.removeEventListener('fullscreenchange',onFullscreen)})
</script>

<template>
 <div class="app-shell">
  <header class="topbar">
   <button class="brand" aria-label="返回动画工作台" @click="mode='editor'">
    <span class="brand-mark"><svg viewBox="0 0 28 28" width="26" height="26" aria-hidden="true"><path d="M5 14 5.4 5.9C5.5 4.7 6.3 4.5 7.2 5.2l5 4.3c1.5-.4 2.9-.4 4.4 0l4.7-4.3c.9-.7 1.8-.4 1.8.7l.4 8c1 2.5.4 5.1-1.5 6.9-2 1.8-4.5 2.5-7.7 2.5-3.4 0-6.1-.9-8-2.8C4.6 18.7 4.2 16.2 5 14Z" fill="currentColor"/><path d="M8 15.3c1.5-.5 3.7-.1 4.8 1.1-1 2.6-4.4 2.4-4.8-1.1Zm9.2 1.1c1.2-1.2 3.2-1.6 4.7-1.1-.3 3.5-3.8 3.7-4.7 1.1Z" fill="#28211d"/></svg></span>
    <span>Black Cat <strong>Studio</strong></span>
   </button>
   <nav class="workspace-tabs" aria-label="工作区"><button v-for="view in views" :key="view.id" :class="{active:mode===view.id||(mode==='motion'&&view.id==='lab')}" :aria-current="mode===view.id||(mode==='motion'&&view.id==='lab')?'page':undefined" @click="mode=view.id"><Icon :name="view.icon" :size="15"/><span>{{view.name}}</span></button></nav>
   <div class="top-actions button-group">
    <template v-if="mode==='editor'">
     <button class="icon-btn desktop-action" :aria-label="playing?'工具栏暂停':'工具栏播放'" :title="playing?'暂停':'播放'" :disabled="!clip" @click="toggle"><Icon :name="playing?'pause':'play'" :size="15"/></button>
     <button class="icon-btn desktop-action" title="停止" aria-label="工具栏停止" :disabled="!clip" @click="seek(0)"><Icon name="stop" :size="13"/></button>
     <span class="heading-divider desktop-action"/>
    </template>
    <button class="icon-btn desktop-action" title="撤销" aria-label="撤销" :disabled="!previous.length" @click="undo"><Icon name="undo" :size="16"/></button>
    <button class="icon-btn desktop-action" title="重做" aria-label="重做" :disabled="!next.length" @click="redo"><Icon name="redo" :size="16"/></button>
    <span class="heading-divider desktop-action"/>
    <button class="icon-btn" title="保存项目" aria-label="保存项目" @click="save"><Icon name="save" :size="17"/></button>
    <button class="text-btn header-import" title="导入" aria-label="导入" @click="importInput?.click()"><Icon name="upload" :size="16"/><span>导入</span></button>
    <button class="text-btn primary" @click="showExport"><Icon name="download" :size="16"/><span>导出</span></button>
   </div>
  </header>

  <main v-if="mode==='editor'" class="workspace">
   <aside class="library">
    <div class="panel-heading"><div class="heading-label"><Icon name="layers" :size="16"/><h2>资产库</h2></div><button class="icon-btn add-asset" title="新建资产" aria-label="新建资产" @click="nameAsset('create')"><Icon name="plus" :size="16"/></button></div>
    <label class="asset-search"><Icon name="search" :size="15"/><input v-model="search" placeholder="搜索资产" aria-label="搜索资产"/><button v-if="search" class="icon-btn" aria-label="清除搜索" @click="search=''"><Icon name="close" :size="13"/></button></label>
    <div class="asset-scroll">
     <div v-if="!matching" class="library-empty">没有找到匹配的资产</div>
     <section v-for="group in groups" v-show="!search || group.items.length" :key="group.id" class="asset-group">
      <button class="group-title" :aria-expanded="expanded.includes(group.id)||!!search" @click="toggleCategory(group.id)">
       <Icon :name="expanded.includes(group.id)||search?'down':'chevron'" :size="12"/><Icon :name="group.icon" :size="14"/><span>{{group.name}}</span><small>{{group.count}}</small>
      </button>
      <div v-if="expanded.includes(group.id)||search" class="asset-list">
       <button v-for="item in group.items" :key="item.id" class="asset-row" :class="{active:asset===item.id}" :aria-pressed="asset===item.id" @click="switchAsset(item.id,group.id)">
        <Icon :name="group.id==='pose'?'layers':group.id==='loop'?'loop':group.id==='expression'?'eye':'play'" :size="13"/><span>{{item.name}}</span><small v-if="'duration' in item">{{(item.duration/1000).toFixed(2)}}s</small>
       </button>
       <p v-if="!group.items.length" class="library-empty">这个分类还没有资产</p>
      </div>
     </section>
    </div>
    <div class="asset-actions button-group">
     <button class="icon-btn" title="重命名资产" aria-label="重命名资产" :disabled="!clip&&!poseAsset" @click="nameAsset('rename')"><Icon name="edit" :size="15"/></button>
     <button class="icon-btn" title="复制资产" aria-label="复制资产" :disabled="!clip&&!poseAsset" @click="nameAsset('duplicate')"><Icon name="copy" :size="15"/></button>
     <button class="icon-btn" title="删除资产" aria-label="删除资产" :disabled="!clip&&!poseAsset" @click="removeAsset"><Icon name="trash" :size="15"/></button>
    </div>
    <button class="reference-tile" @click="mode='reference'"><span class="reference-thumb"><img :src="`${assetBase}assets/references/stand.png`" alt=""/></span><span><strong>原始参考</strong><small>查看角色对照</small></span><Icon name="chevron" :size="14"/></button>
   </aside>

   <section class="canvas-area">
    <div class="panel-heading canvas-heading">
     <div class="heading-label"><Icon name="box" :size="16"/><h2>角色画布</h2><span class="heading-divider"/><span class="canvas-asset">{{activeName}}</span></div>
     <div class="mode-switch"><button :class="{active:!clean}" @click="clean=false"><Icon name="edit" :size="13"/>编辑</button><button :class="{active:clean}" @click="clean=true"><Icon name="eye" :size="13"/>预览</button></div>
    </div>
    <div class="canvas-wrap" ref="stageWrap">
     <Stage :rig="project.rig" :pose="pose" :selected="selectedPart" :clean="clean" :guides="showGuides" :bones="bones" :bg="bg" :zoom="zoom" :tool="tool" :ghosts="ghosts" :reference="showRef?referenceFile:undefined" :reference-pose="alignedRef" :reference-opacity="refOpacity" @select="selectPart" @transform-start="beginTransform" @transform-preview="previewTransform" @transform-end="endTransform" @transform-cancel="cancelTransform"/>
     <div v-if="!clean" class="canvas-tools button-group">
      <button class="icon-btn" :class="{active:tool==='select'}" aria-label="选择部件" title="选择部件" @click="tool='select'"><Icon name="cursor" :size="15"/></button>
      <button v-for="control in transformTools" :key="control.id" class="icon-btn" :class="{active:tool===control.id}" :aria-label="control.name" :title="control.name" :aria-pressed="tool===control.id" @click="tool=control.id"><Icon :name="control.icon" :size="15"/></button>
      <span class="heading-divider"/>
      <button class="icon-btn" :class="{active:tool==='hand'}" aria-label="平移画布" title="平移画布" @click="tool='hand'"><Icon name="hand" :size="15"/></button>
      <span class="heading-divider"/>
      <button class="icon-btn" :class="{active:showGuides}" aria-label="切换画布基准线" title="地面基准线与坐标轴" :aria-pressed="showGuides" @click="showGuides=!showGuides"><Icon name="cross" :size="15"/></button>
      <button class="icon-btn" :class="{active:bones}" aria-label="切换控制点与骨骼" title="控制点与骨骼" :aria-pressed="bones" @click="bones=!bones"><Icon name="graph" :size="15"/></button>
      <button class="icon-btn" :class="{active:onion}" aria-label="洋葱皮" title="洋葱皮" :aria-pressed="onion" @click="onion=!onion"><Icon name="ghost" :size="15"/></button>
      <button class="icon-btn" :class="{active:showRef}" aria-label="叠加参考图" title="叠加参考图" :aria-pressed="showRef" @click="showRef=!showRef"><Icon name="image" :size="15"/></button>
     </div>
     <div v-if="showRef&&!clean" class="canvas-opacity"><label>参考图 <input type="range" min="0" max="1" step=".01" v-model.number="refOpacity" aria-label="画布参考图透明度"/><output>{{Math.round(refOpacity*100)}}%</output></label></div>
     <div v-if="clean" class="clean-actions button-group"><button class="icon-btn" :aria-label="playing?'暂停预览':'播放预览'" :title="playing?'暂停预览':'播放预览'" @click="toggle"><Icon :name="playing?'pause':'play'" :size="16"/></button><button class="icon-btn" aria-label="退出纯净预览" title="退出纯净预览" @click="closePreview"><Icon name="close" :size="16"/></button></div>
    </div>
    <div class="canvas-footer">
     <div class="button-group"><Icon name="grid" :size="15"/><select v-model="bg" aria-label="画布背景"><option value="checker">透明棋盘格</option><option value="light">浅色背景</option><option value="dark">深色背景</option></select></div>
     <div class="button-group zoom-tools"><button class="icon-btn" title="缩小画布" aria-label="缩小画布" :disabled="zoom<=.5" @click="zoom=clamp(zoom-.25,.5,3)"><Icon name="minus" :size="15"/></button><button class="text-btn zoom-readout" title="还原缩放" @click="zoom=1">{{Math.round(zoom*100)}}%</button><button class="icon-btn" title="放大画布" aria-label="放大画布" :disabled="zoom>=3" @click="zoom=clamp(zoom+.25,.5,3)"><Icon name="plus" :size="15"/></button><span class="heading-divider"/><button class="icon-btn" title="全屏预览" aria-label="全屏预览" @click="fullscreen"><Icon name="maximize" :size="16"/></button></div>
    </div>
   </section>

   <Inspector :rig="project.rig" :part="selectedPart" :channel="selectedChannel" :clip="clip" :frame="key" :field="field" :overlays="overlayIds" :clips="project.clips" :poses="project.poses" @part="selectPart" @channel="channel=>{if (channel!==selectedChannel) selectedKey=null;selectedChannel=channel}" @value="(channel,value:Value)=>setField(channel,value)" @ease="setEase" @resize="resize" @clip="editClip" @overlay="toggleLayer"/>
   <Timeline :clip="clip" :time="time" :fps="fps" :speed="speed" :playing="playing" :part="selectedPart" :channel="selectedChannel" :key-time="selectedKey" @seek="seek" @select="selectTrack" @move="moveKey" @play="toggle" @loop="modifyClip(draft=>draft.loop=!draft.loop)" @fps="fps=$event" @speed="speed=$event" @add="addFrame" @copy="duplicateKey" @remove="deleteKey"/>
  </main>

  <main v-else-if="mode==='reference'" class="secondary-view reference-page">
   <section class="secondary-main">
    <div class="secondary-heading"><Icon name="image" :size="21"/><div><h1>角色对照</h1><p>用原图逐一核对角色轮廓、眼睛和落脚位置。</p></div></div>
    <div class="compare-grid" :class="{solo:!compare}">
     <section v-if="compare"><h2>原始造型</h2><Stage :rig="project.rig" :pose="comparisonPose" :reference="importedReference||referenceUrl(referenceFrame)" :reference-pose="referenceFrame" :reference-opacity="1" label="原始参考画布" only-reference :guides="true"/></section>
     <section>
      <h2>{{ selectedRegion ? '标准静止姿态' : 'SVG 姿态' }}</h2>
      <Stage :rig="project.rig" :pose="comparisonPose" :guides="true" :reference="showRef?(importedReference||referenceUrl(referenceFrame)):undefined"
       :reference-pose="referenceFrame" :reference-opacity="refOpacity" :highlight="!!selectedRegion" :selected="selectedRegion?.geometry?.id" @select="selectRegionByPart">
       <template v-if="selectedRegion" #overlay>
        <g class="anatomy-marker" aria-hidden="true" :transform="`translate(${project.rig.offset.join(' ')})`">
         <circle :cx="selectedRegion.anchor[0]" :cy="selectedRegion.anchor[1]" r="3"/>
         <path :d="`M ${selectedRegion.pivot[0]-5} ${selectedRegion.pivot[1]} h 10 M ${selectedRegion.pivot[0]} ${selectedRegion.pivot[1]-5} v 10`"/>
        </g>
       </template>
      </Stage>
     </section>
    </div>
    <div class="reference-strip" aria-label="参考姿态">
     <button v-for="item in refPresets" :key="item.id" :class="{active:referenceFrame===item.id}" @click="referenceFrame=item.id"><img :src="referenceUrl(item.id)" alt=""/><span>{{item.name}}</span></button>
    </div>
   </section>
   <aside class="secondary-side">
    <div class="panel-heading"><div class="heading-label"><Icon name="sliders" :size="16"/><h2>对照设置</h2></div></div>
    <div class="side-fields">
     <label class="toggle-row"><span>并排对照</span><input type="checkbox" class="switch" v-model="compare"/></label>
     <label class="toggle-row"><span>叠加参考图</span><input type="checkbox" class="switch" v-model="showRef"/></label>
     <label class="stack">叠加透明度 <output>{{Math.round(refOpacity*100)}}%</output><input type="range" min="0" max="1" step=".01" v-model.number="refOpacity" aria-label="叠加透明度" :disabled="!showRef"/></label>
     <label v-if="anatomyRegions.length" class="toggle-row"><span>显示身体区域</span><input type="checkbox" class="switch" v-model="anatomyView" @change="toggleAnatomy"/></label>
     <AnatomyInspector v-if="selectedRegion" :regions="anatomyRegions" :selected="selectedRegion.region.id" @select="anatomySelection=$event"/>
     <button class="text-btn outlined" @click="importInput?.click()"><Icon name="upload" :size="15"/>导入参考图</button>
     <button v-if="importedReference" class="text-btn outlined" @click="commit(draft=>{delete draft.reference})">恢复原始参考图</button>
     <a class="text-btn outlined" :href="`${assetBase}assets/references/original.png`" target="_blank" rel="noopener"><Icon name="image" :size="15"/>打开完整参考图</a>
    </div>
   </aside>
  </main>
  <SkeletonStudio v-else-if="mode==='rig'" :project="project" @update="replaceProject"/>
  <MotionLab v-else-if="mode==='motion'" :project="project" @back="mode='lab'" @save="motion=>commit(draft=>{draft.motion=motion})"/>
  <BehaviorPanel v-else :key="mode" :mode="mode" :project="project" @change="changeEdge" @natural="mode='motion'"/>

  <footer class="statusbar">
   <div><span class="status-dot" :class="{dirty}"/><span>{{dirty?'有未保存的修改':'本地项目'}}</span><span class="heading-divider"/><span>小黑猫</span></div>
   <div><Icon name="keyboard" :size="14"/><span>Space 播放 / 暂停</span><span class="heading-divider"/><span>{{fps}} FPS</span></div>
  </footer>

  <input ref="importInput" class="visually-hidden" tabindex="-1" type="file" accept=".json,.svg,.png,.webp,.jpg,.jpeg" @change="importSelected"/>
  <dialog ref="nameDialog" class="dialog" aria-labelledby="asset-dialog-title">
   <form @submit.prevent="submitName">
    <div class="dialog-title"><h2 id="asset-dialog-title">{{{create:'新建资产',rename:'重命名资产',duplicate:'复制资产'}[assetAction]}}</h2><button type="button" class="icon-btn" aria-label="关闭" @click="nameDialog?.close()"><Icon name="close" :size="17"/></button></div>
    <label class="stack">名称<input v-model="draftName" required maxlength="60" autofocus placeholder="输入资产名称"/></label>
    <label v-if="assetAction==='create'" class="stack">分类<select v-model="draftType"><option v-for="group in categories" :key="group.id" :value="group.id">{{group.name}}</option></select></label>
    <div class="dialog-actions"><button type="button" class="text-btn outlined" @click="nameDialog?.close()">取消</button><button class="text-btn primary" type="submit" :disabled="!draftName.trim()">确定</button></div>
   </form>
  </dialog>
  <dialog ref="exportDialog" class="dialog" aria-labelledby="export-dialog-title" @cancel="exportBusy&&$event.preventDefault()">
   <form @submit.prevent="doExport">
    <div class="dialog-title"><h2 id="export-dialog-title">导出资产</h2><button type="button" class="icon-btn" aria-label="关闭导出" :disabled="exportBusy" @click="exportDialog?.close()"><Icon name="close" :size="17"/></button></div>
    <label class="stack">文件格式<select v-model="exportKind" :disabled="exportBusy"><option v-for="option in exportKinds" :key="option.id" :value="option.id" :disabled="option.disabled">{{option.name}}</option></select></label>
    <div v-if="['sequence','sheet','png'].includes(exportKind)" class="dialog-fields">
     <label v-if="exportKind!=='png'" class="stack">采样 FPS<input v-model.number="exportFps" type="number" min="1" max="120" required :disabled="exportBusy"/></label>
     <label class="stack">尺寸倍率<input v-model.number="exportScale" type="number" min="1" max="4" required :disabled="exportBusy"/></label>
     <label v-if="exportKind==='sheet'" class="stack">精灵图列数<input v-model.number="exportCols" type="number" min="1" max="24" required :disabled="exportBusy"/></label>
     <label v-if="exportKind==='sheet'" class="stack">行数（0 自动）<input v-model.number="exportRows" type="number" min="0" max="80" required :disabled="exportBusy"/></label>
    </div>
    <div v-if="exportError" class="inline-error" role="alert">{{exportError}}</div><p v-if="exportProgress" role="status">{{exportProgress}}</p>
    <div class="dialog-actions"><button type="button" class="text-btn outlined" :disabled="exportBusy" @click="exportDialog?.close()">取消</button><button class="text-btn primary" type="submit" :disabled="exportBusy||exportKinds.find(o=>o.id===exportKind)?.disabled"><Icon name="download" :size="15"/>导出文件</button></div>
   </form>
  </dialog>
  <div v-if="notice" class="toast" role="status">{{notice}}</div>
 </div>
</template>
