import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync,readdirSync } from 'node:fs'
import test from 'node:test'
import type { Clip, Pose, PoseAsset, Project } from '../packages/animation-core/types.ts'
import { applyLayers, eventsBetween, interpolate, resolvePose, sampleClip } from '../packages/animation-core/sampling.ts'
import { advancePointerTracking, applyPointerTracking } from '../packages/animation-core/pointer-tracking.ts'
import { Behavior, findPath } from '../packages/animation-core/state-machine.ts'
import { geometry, svgDocument } from '../packages/svg-renderer/index.ts'
import { validate } from '../src/files.ts'
import { blackCatCharacter } from '../packages/animation-core/anatomy.ts'
import { prepareCharacter } from '../packages/animation-core/character.ts'
import { gaitSpeeds, GaitMotion, motionDefaults } from '../packages/animation-core/gait.ts'
import { NaturalController } from '../packages/animation-core/natural-controller.ts'
import type { CatLeg } from '../packages/animation-core/skeleton.ts'
import type { Point } from '../packages/animation-core/types.ts'

const base=new URL('../public/assets/',import.meta.url)
const read=(file:string)=>JSON.parse(readFileSync(new URL(file,base),'utf8'))
const assets=<T>(dir:string):T[]=>readdirSync(new URL(dir,base)).filter(file=>file.endsWith('.json')).map(file=>read(`${dir}/${file}`))
const project:Project={version:1,rig:read('character/rig.json'),poses:assets<PoseAsset>('poses'),clips:['animations','expressions','effects'].flatMap(assets<Clip>),graph:read('state-machine/default.json')}
const clip=(id:string)=>project.clips.find(c=>c.id===id)!
const near=(a:number,b:number,epsilon=.08)=>assert.ok(Math.abs(a-b)<epsilon,`${a} and ${b} differ by ≥ ${epsilon}`)
const position=(pose:Pose,id:string)=>geometry(project.rig,pose).find(part=>part.id===id)!.pivot

test('natural gait plants each support foot as speed changes and settles all four paws after deceleration', () => {
  const gait = new GaitMotion(prepareCharacter(project)!)
  let sawSuspension = false
  let previous: Partial<Record<CatLeg, Point>> = {}
  for (const speed of [gaitSpeeds.walk, gaitSpeeds.trot, gaitSpeeds.gallop, 0]) {
    gait.setSpeed(speed)
    for (let frame = 0; frame < 300; frame++) {
      gait.advance(10)
      const next = gait.sample()
      sawSuspension ||= speed === gaitSpeeds.gallop && next.contacts.length === 0
      for (const foot of next.contacts) {
        if (previous[foot]) assert.deepEqual(next.world[foot], previous[foot])
        assert.ok(next.residuals[foot]! < 1, `${next.gait} ${foot} residual ${next.residuals[foot]}`)
      }
      previous = Object.fromEntries(next.contacts.map(foot => [foot, next.world[foot]]))
    }
    assert.equal(gait.speed, speed)
  }
  assert.ok(sawSuspension)
  assert.ok(gait.settled)
  assert.equal(gait.sample().contacts.length, 4)
})

test('natural motion is deterministic across tick partitions and persists versioned settings and bindings', () => {
  const setup = prepareCharacter(project)!
  const saved = validate(JSON.parse(JSON.stringify({
    ...project,
    character: { ...blackCatCharacter, skeleton: setup.definition, bindings: [{ part: 'Head', bones: ['Head'] }] },
    motion: { ...motionDefaults, seed: 423, transitionMs: 180 },
  })))
  const first = new NaturalController(saved, prepareCharacter(saved)!)
  const second = new NaturalController(saved, prepareCharacter(saved)!)
  for (const actor of [first, second]) {
    actor.setSpeed(60)
    actor.setLook([218, 112])
  }
  for (let i = 0; i < 60; i++) first.advance(1000)
  for (let i = 0; i < 3750; i++) second.advance(16)
  assert.deepEqual(first.sample(), second.sample())
  assert.ok(!/NaN|Infinity/.test(svgDocument(project.rig, first.sample().pose)))
  assert.throws(() => validate({ ...saved, motion: { ...motionDefaults, seed: -1 } }), /运动参数无效/)
})

test('natural behaviors use actual transitional poses and resume gait after wake, stretch and reach', () => {
  const actor = new NaturalController(project, prepareCharacter(project)!)
  assert.ok(actor.play('sleep'))
  actor.advance(4400)
  assert.equal(actor.state, 'sleep')
  const asleep = actor.sample().pose
  assert.ok(actor.play('wake-stretch'))
  assert.deepEqual(actor.sample().pose, asleep)
  let sawStretch = false
  for (let i = 0; i < 85; i++) {
    actor.advance(50)
    sawStretch ||= actor.state === 'idle' && actor.action === 'wake-stretch'
  }
  assert.ok(sawStretch)
  assert.ok(actor.sample().isGait)
  assert.ok(actor.play('groom'))
  actor.advance(790)
  assert.equal(actor.action, 'groom')
  assert.ok(!actor.sample().motion.contacts.includes('FrontLegNear'))
  actor.setSpeed(25)
  actor.advance(2700)
  assert.equal(actor.state, 'walk')
})

test('pointer tracking gives the eyes a faster response and yields to authored motion', () => {
 const driver = new Behavior(project)
 const base = driver.sample()
 const target = [0, 0] as [number, number]
 const strength = { eyes: 1, head: 1 }
 const one = advancePointerTracking(undefined, driver, base, target, strength, 160)
 let many
 for (let index = 0; index < 10; index++) many = advancePointerTracking(many, driver, base, target, strength, 16)
 near(one.left[0], many!.left[0], 1e-10)
 near(one.rotation, many!.rotation, 1e-10)
 const final = advancePointerTracking(one, driver, base, target, strength, 2000)
 assert.ok(one.left[0] / final.left[0] > one.rotation / final.rotation)
 assert.ok(final.left[0] < final.right[0] && final.right[0] < 0)
 const posed = applyPointerTracking(base, final)
 assert.equal(posed.FrontLegNear, base.FrontLegNear)
 assert.notDeepEqual(position(posed, 'EyeHighlights'), position(base, 'EyeHighlights'))
 assert.deepEqual(applyPointerTracking(base, advancePointerTracking(final, driver, base, undefined, strength, 2500)), base)

 driver.overlayIds = ['head-tilt']
 driver.advance(300)
 const tilt = advancePointerTracking(undefined, driver, driver.sample(), target, strength, 160)
 assert.deepEqual(tilt.head, [0, 0])
 assert.equal(tilt.rotation, 0)
 assert.ok(tilt.left[0] < 0)
 driver.overlayIds = ['look-around']
 driver.advance(400)
 const look = advancePointerTracking(undefined, driver, driver.sample(), target, strength, 160)
 assert.deepEqual(look.left, [0, 0])
 assert.deepEqual(look.right, [0, 0])
 assert.ok(driver.trigger('sleep'))
 const leaving = advancePointerTracking(final, driver, driver.sample(), target, strength, 16)
 assert.ok(leaving.left[0] > final.left[0] && leaving.left[0] < 0)
 driver.advance(5000)
 assert.equal(driver.state, 'sleep')
 const asleep = driver.sample()
 assert.equal(applyPointerTracking(asleep, advancePointerTracking(leaving, driver, asleep, target, strength, 2500)), asleep)
})

test('bundled project validates and rendering uses stable semantic parts',()=>{
 assert.equal(validate(project),project)
 const svg=svgDocument(project.rig,resolvePose(project,'stand'))
 assert.match(svg,/viewBox="0 0 320 260"/)
 assert.match(svg,/data-part="FrontLegNear"/)
 assert.match(svg,/clipPathUnits="userSpaceOnUse"/)
 assert.doesNotMatch(svg,/data-part="Whirl"/)
 const clipId=(svg:string)=>svg.match(/<clipPath id="([^"]+)"/)?.[1]
 assert.notEqual(clipId(svg),clipId(svgDocument(project.rig,resolvePose(project,'airborne'))))
})
test('the same time always samples identically and loop endpoints match',()=>{
 for(const id of ['idle','sit-idle','run-loop','push-loop','spin-push-loop','tail-swing','blink','sleep-loop','walk-loop']){
  const c=clip(id)
  const time=c.duration*.717
  const sample=sampleClip(project,c,time)
  sampleClip(project,c,14)
  assert.deepEqual(sampleClip(project,c,time),sample,id)
  assert.deepEqual(sampleClip(project,c,0,false),sampleClip(project,c,c.duration,false),id)
 }
})
test('one-shots start, replay and reset from the current silhouette',()=>{
 const actor=new Behavior(project)
 actor.advance(925)
 const idle=actor.sample()
 assert.ok(actor.playAction('stretch'))
 assert.deepEqual(actor.sample(),idle)
 actor.advance(590)
 const stretched=actor.sample()
 assert.notDeepEqual(stretched,idle)
 assert.ok(actor.playAction('stretch'))
 assert.deepEqual(actor.sample(),stretched)
 actor.advance(500)
 const beforeReset=actor.sample()
 assert.ok(actor.trigger('idle'))
 assert.deepEqual(actor.sample(),beforeReset)
 actor.advance(110)
 assert.equal(actor.currentClip?.id,'idle')
 assert.deepEqual(actor.sample(),new Behavior(project).sample())
})
test('bespoke sit and rise keep a continuous head and tail trajectory',()=>{
 for(const id of ['sit-down','stand-up','lie-down','rise-from-lie','jump']){
  const c=clip(id)
  const first=sampleClip(project,c,0,false), last=sampleClip(project,c,c.duration,false)
  assert.deepEqual(first,resolvePose(project,c.startPose),id)
  assert.deepEqual(last,resolvePose(project,c.endPose),id)
  for(let t=10;t<=c.duration;t+=10){
   const a=position(sampleClip(project,c,t-10,false),'Head')
   const b=position(sampleClip(project,c,t,false),'Head')
   near(Math.hypot(a[0]-b[0],a[1]-b[1]),0,10)
  }
 }
})
test('WalkLoop sweeps the planted paw backward and swings the lifted paw forward',()=>{
 const walk=clip('walk-loop')
 const paw=(time:number)=>{
  const [a,b,c,d,e,f]=geometry(project.rig,sampleClip(project,walk,time)).find(part=>part.id==='FrontLegNear')!.matrix
  return [a*103+c*139+e,b*103+d*139+f]
 }
 assert.ok(paw(220)[0]<paw(0)[0])
 assert.ok(paw(660)[0]>paw(440)[0])
 assert.ok(paw(660)[1]<paw(220)[1]-4)
})
function partPoint(asset:string,time:number,id:string,[x,y]:[number,number]) {
 const part=geometry(project.rig,sampleClip(project,clip(asset),time)).find(value=>value.id===id)!
 const [a,b,c,d,e,f]=part.matrix
 return [a*x+c*y+e,b*x+d*y+f]
}
test('RunLoop has a hind-leg push, suspension and a front-leg landing',()=>{
 const paw=(id:string,t:number,point:[number,number])=>partPoint('run-loop',t,id,point)
 const hindNear:[number,number]=[52,141], hindFar:[number,number]=[65,139]
 const frontNear:[number,number]=[103,141], frontFar:[number,number]=[117,140]
 assert.ok(paw('HindLegNear',80,hindNear)[1]>203)
 for(const [id,point] of [['HindLegNear',hindNear],['HindLegFar',hindFar],['FrontLegNear',frontNear],['FrontLegFar',frontFar]] as const){
  assert.ok(paw(id,160,point)[1]<197, id)
 }
 assert.ok(paw('FrontLegFar',240,frontFar)[1]>203)
 assert.ok(paw('FrontLegNear',320,frontNear)[1]>203)
 assert.ok(paw('HindLegFar',480,hindFar)[1]>202)
})
test('PushLoop holds paw contact and keeps a hind paw planted without running effects',()=>{
 for(let time=0;time<800;time+=10) {
  const pose=sampleClip(project,clip('push-loop'),time)
  assert.equal(pose.PushCrate.visibility,true)
  for(const id of ['Whirl','WhirlStreak','SpeedLines','Dust']) assert.equal(pose[id].visibility,false)
  const contact=partPoint('push-loop',time,'FrontLegFar',[117,140])
  const crate=partPoint('push-loop',time,'PushCrate',[186,91])
  near(contact[0],crate[0],2)
  const rearNear=partPoint('push-loop',time,'HindLegNear',[52,141])
  const rearFar=partPoint('push-loop',time,'HindLegFar',[65,139])
  assert.ok(Math.max(rearNear[1],rearFar[1])>203)
 }
})
test('spin push restores the 0.2.0 pose, keyframes, timings and events',()=>{
 const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
 assert.equal(hash(project.poses.find(pose=>pose.id==='spin-push')!.parts),'d4e279be03ecf20218d393eaf5f1e273aa162f872df800a985f2367ae3a0f2ca')
 const originals={
  start:'80fdaecc5e83ed0dfa63a7878af3a103e7c75c59e85ec4dff1eb827e35e5b6c1',
  loop:'9553dc3384afaa69a0005c1db071c340a58b5859122bfd18a597d29e5f78eb2d',
  stop:'da1d91983d658b74ca513874f46ed8ecf48199f192d0b29c0e283dbce6c940c9',
 }
 for(const [part,expected] of Object.entries(originals)){
  const {id,name,startPose,endPose,...motion}=clip(`spin-push-${part}`)
  assert.equal(hash(motion),expected,id)
  assert.ok(name.startsWith('推东西'))
  assert.equal(startPose,part==='start'?'stand':'spin-push')
  assert.equal(endPose,part==='stop'?'stand':'spin-push')
 }
 const actor=new Behavior(project)
 assert.ok(actor.trigger('spin-push'))
 actor.advance(1500)
 assert.equal(actor.state,'spin-push')
 assert.equal(actor.sample().Whirl.visibility,true)
 assert.ok(actor.trigger('push'))
 actor.advance(1700)
 assert.equal(actor.state,'push')
 assert.equal(actor.sample().Whirl.visibility,false)
 assert.equal(actor.sample().PushCrate.visibility,true)
})
test('Idle transitions do not bring back an already faded prop or dust',()=>{
 for(const [state,part,times] of [['push','PushCrate',[450,480,510]],['run','Dust',[440,490,550]]] as const) {
  const actor=new Behavior(project,state)
  assert.ok(actor.trigger('idle'))
  let elapsed=0
  for(const time of times){
   actor.advance(time-elapsed)
   const patch=actor.sample()[part]
   assert.ok(!patch.visibility || patch.opacity===0, `${part} at ${time}ms`)
   elapsed=time
  }
 }
})
test('Bézier topology and tail handles interpolate independently',()=>{
 assert.equal(interpolate('M 0 0 C 0 2 8 8 10 10 Z','M 4 4 C 4 6 12 12 14 14 Z',.5),'M 2 2 C 2 4 10 10 12 12 Z')
 assert.equal(interpolate('M 0 0 L 3 3','M 0 0 C 1 1 2 2 3 3',.5),'M 0 0 L 3 3')
 const sit=resolvePose(project,'sit')
 const animated=applyLayers(sit,[{clip:clip('tail-swing'),time:620,weight:.5}])
 assert.deepEqual(animated.Tail.controlPoints,[[44,131],[16,139.5],[-4.5,110],[10.5,95]])
 assert.deepEqual(animated.Tail.rotation,sit.Tail.rotation)
})
test('sleep covers the pupils before fading them and holds the closed eyelids through the loop',()=>{
 const lie=resolvePose(project,'lie'), curl=resolvePose(project,'curl')
 const halfClosed=sampleClip(project,clip('fall-asleep'),525)
 const halfOpen=sampleClip(project,clip('wake-up'),425)
 const actor=new Behavior(project,'sleep')
 actor.advance(1700)
 const sleeping=actor.sample()
 const closed=sampleClip(project,clip('fall-asleep'),850)
 for(const eye of ['EyeLeft','EyeRight']){
  assert.notEqual(halfClosed[eye].path,lie[eye].path)
  assert.notEqual(halfClosed[eye].path,curl[eye].path)
  assert.notEqual(halfOpen[eye].path,curl[eye].path)
  assert.notEqual(halfOpen[eye].path,lie[eye].path)
  assert.equal(closed[eye].path,curl[eye].path)
  assert.equal(sleeping[eye].path,curl[eye].path)
 }
 for(const part of ['PupilLeft','PupilRight','EyeHighlights','EyeHighlightRight']){
  assert.equal(halfClosed[part].opacity,1)
  assert.equal(halfOpen[part].opacity,1)
  assert.equal(closed[part].opacity,0)
  assert.equal(sleeping[part].opacity,0)
 }
})
test('overlays compose by layer and sampled high-speed marks stay in run segments',()=>{
 const active=applyLayers(resolvePose(project,'run'),[{clip:clip('focused'),time:0},{clip:clip('run-loop'),time:65}])
 assert.equal(active.Whirl.visibility,false)
 assert.equal(active.Dust.visibility,true)
 assert.notEqual(active.EyeLeft.rotation,0)
 assert.equal(sampleClip(project,clip('run-start'),100).Whirl.visibility,false)
 assert.equal(sampleClip(project,clip('run-stop'),550).Whirl.visibility,false)
 assert.deepEqual(eventsBetween(clip('run-loop'),310,900),[{name:'stride',time:560},{name:'stride',time:880}])
})
test('state routing follows conditions and bundled Sleep → Run transitions',()=>{
 assert.deepEqual(findPath(project.graph,'sleep','run')?.map(edge=>edge.clip),['wake-up','rise-from-lie','run-start'])
 assert.deepEqual(findPath(project.graph,'run','push')?.map(edge=>edge.clip),['run-stop','push-start'])
 const graph=structuredClone(project.graph)
 graph.edges.find(e=>e.from==='idle'&&e.to==='run')!.condition='allowed'
 assert.equal(findPath(graph,'idle','run')?.length,2)
 assert.equal(findPath(graph,'idle','run',new Set(['allowed']))?.length,1)
 assert.equal(findPath(graph,'missing','run'),undefined)
})
test('HugStar holds the star with both paws and has continuous clip seams',()=>{
 const hugged=clip('hug-star'),enter=clip('hug-star-in'),leave=clip('hug-star-out')
 const sit=resolvePose(project,'sit')
 assert.equal(hugged.category,'loop')
 assert.equal(hugged.loop,true)
 assert.deepEqual(sampleClip(project,hugged,0,false),sampleClip(project,hugged,hugged.duration,false))
 const held=sampleClip(project,hugged,0)
 assert.equal(held.Star.visibility,true)
 assert.equal(held.Star.opacity,1)
 assert.match(held.Star.path as string,/Q/)
 for(const eye of ['EyeLeft','EyeRight']) assert.notEqual(held[eye].path,sit[eye].path)
 for(const detail of ['PupilLeft','PupilRight','EyeHighlights','EyeHighlightRight']) assert.equal(held[detail].opacity,0)
 const inhaled=sampleClip(project,hugged,1500)
 const rise=position(inhaled,'Star')[1]-position(held,'Star')[1]
 assert.ok(rise<0)
 for(const paw of ['FrontLegNear','FrontLegFar']){
  assert.notEqual(held[paw].path,sit[paw].path)
  assert.ok(Number(held[paw].z)>Number(held.Star.z))
  near(position(inhaled,paw)[1]-position(held,paw)[1],rise)
 }
 for(const paw of ['HindLegNear','HindLegFar']) assert.deepEqual(held[paw],sit[paw])
 for(const time of [0,1500,3000]){
  const star=geometry(project.rig,sampleClip(project,hugged,time)).find(part=>part.id==='Star')!
  assert.ok(star.pivot[0]>120&&star.pivot[0]<180,`star x at ${time}ms`)
  assert.ok(star.pivot[1]>150&&star.pivot[1]<200,`star y at ${time}ms`)
 }
 assert.deepEqual(sampleClip(project,enter,enter.duration,false),held)
 assert.deepEqual(sampleClip(project,leave,0,false),held)
 assert.deepEqual(sampleClip(project,leave,leave.duration,false),sit)
 for(let time=0;time<=enter.duration;time+=20){
  const star=geometry(project.rig,sampleClip(project,enter,time,false)).find(part=>part.id==='Star')!
  assert.ok(star.pivot[1]>150,`star stays at the chest at ${time}ms`)
 }
 assert.deepEqual(findPath(project.graph,'sit','hug-star')?.map(edge=>edge.clip),['hug-star-in'])
 assert.deepEqual(findPath(project.graph,'hug-star','sit')?.map(edge=>edge.clip),['hug-star-out'])
})
test('interrupting HugStar releases the currently visible star without a flash',()=>{
 for(const time of [0,40,112,155,220,310]){
  const actor=new Behavior(project,'sit')
  assert.ok(actor.trigger('hug-star'))
  actor.advance(time)
  const captured=actor.sample()
  const alpha=captured.Star.visibility ? Number(captured.Star.opacity) : 0
  assert.ok(actor.trigger('idle'))
  assert.deepEqual(actor.sample(),captured)
  for(let ms=5;ms<=clip('hug-star-out').duration;ms+=5){
   actor.advance(5)
   const star=geometry(project.rig,actor.sample()).find(part=>part.id==='Star')!
   if(star.visible && star.alpha>0){
    assert.ok(star.alpha<=alpha+0.000001,`star brightened ${ms}ms after interruption at ${time}ms`)
    assert.ok(star.pivot[1]>150,`star left the chest after interruption at ${time}ms`)
   }
  }
  actor.advance(1000)
  assert.equal(actor.state,'idle')
  assert.equal(actor.sample().Star.visibility,false)
 }
})
test('behavior interruption captures the current pose and respects safe and locked rules',()=>{
 const actor=new Behavior(project)
 assert.ok(actor.trigger('run'))
 actor.advance(290)
 const before=actor.sample()
 assert.ok(actor.trigger('idle'))
 assert.deepEqual(actor.sample(),before)
 actor.advance(900)
 assert.equal(actor.state,'idle')
 assert.ok(actor.trigger('run'))
 actor.advance(490)
 assert.ok(actor.trigger('sit'))
 assert.equal(actor.pending,'sit')
 actor.advance(90)
 assert.equal(actor.pending,undefined)
 assert.equal(actor.transitioning?.to,'idle')
 actor.advance(1800)
 assert.equal(actor.state,'sit')
 const jumping=new Behavior(project)
 jumping.trigger('jump')
 jumping.advance(320)
 jumping.trigger('run')
 assert.equal(jumping.pending,'run')
 jumping.advance(240)
 assert.equal(jumping.state,'jump')
 jumping.advance(1600)
 assert.equal(jumping.state,'run')
})
test('clock accumulation is independent of requestAnimationFrame frequency',()=>{
 for (const hz of [30,60,120,144]) {
  const actor=new Behavior(project,'sleep'), fixed=new Behavior(project,'sleep')
  actor.trigger('run'); fixed.trigger('run')
  const total=2517
  for(let i=0;i<hz;i++) actor.advance(total/hz)
  fixed.advance(total)
  assert.equal(actor.state,fixed.state)
  near(actor.time,fixed.time,.00001)
  near(position(actor.sample(),'Head')[1],position(fixed.sample(),'Head')[1],.00001)
 }
})
