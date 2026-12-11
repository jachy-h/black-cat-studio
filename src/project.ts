import rig from '../public/assets/character/rig.json'
import graph from '../public/assets/state-machine/default.json'
import type { Clip, PoseAsset, Project } from '../packages/animation-core/types'

const poses = Object.values(import.meta.glob('../public/assets/poses/*.json', { eager: true, import: 'default' })) as PoseAsset[]
const clips = Object.values(import.meta.glob('../public/assets/{animations,expressions,effects}/*.json', { eager: true, import: 'default' })) as Clip[]
export const libraryOrder = ['idle','sit-idle','hug-star','hug-star-in','hug-star-out','run-loop','push-loop','spin-push-loop','walk-loop','lie-idle','sleep-loop','jump','stretch','wave','sit-down','stand-up','run-start','run-stop','push-start','push-stop','spin-push-start','spin-push-stop','blink','tail-swing','look-around','head-tilt','normal','happy','curious','angry','sad','surprised','sleepy','focused','confused']
export const poseOrder = ['stand','sit','lie','curl','crouch','airborne','run','push','spin-push','upright']
const rank = (list: string[], id: string) => list.includes(id) ? list.indexOf(id) : list.length
poses.sort((a,b) => rank(poseOrder,a.id) - rank(poseOrder,b.id))
clips.sort((a,b) => rank(libraryOrder,a.id) - rank(libraryOrder,b.id))
export const defaultProject = {version: 1, rig, graph, poses, clips} as Project

// Upgrade only values that still match the previous bundled data in saved projects.
const oldTrackKeys: Record<string, Record<string, number>> = {
  stretch: { 'Tail.controlPoints': 1261472827 },
  'sit-down': { 'Tail.controlPoints': 450367741 },
  'stand-up': { 'Tail.controlPoints': 1690112527 },
  sleepy: { 'EyeLeft.path': 2683383535, 'EyeRight.path': 1657192520 },
  'fall-asleep': {
    'EyeLeft.path': 3121142411,
    'EyeRight.path': 512692781,
    'PupilLeft.opacity': 1799926848,
    'PupilRight.opacity': 1799926848,
    'EyeHighlights.opacity': 1799926848,
    'EyeHighlightRight.opacity': 1799926848,
  },
  'wake-up': {
    'EyeLeft.path': 987556684,
    'EyeRight.path': 1869232422,
    'PupilLeft.opacity': 1090574293,
    'PupilRight.opacity': 1090574293,
    'EyeHighlights.opacity': 1090574293,
    'EyeHighlightRight.opacity': 1090574293,
  },
}
const oldCurlEyePaths = { EyeLeft: 2907330559, EyeRight: 2084240120 }
const motionReviewClips: Record<string, number> = {
  'crouch-down': 998370895,
  'fall-asleep': 2478050067,
  jump: 707293994,
  'lie-down': 1951453965,
  'lie-idle': 1802997117,
  'lower-upright': 3523852573,
  'rise-from-lie': 2500948486,
  'rise-to-sit': 2169646603,
  'rise-upright': 620478167,
  'sleep-loop': 769891084,
  stretch: 820791729,
  uncrouch: 4281935470,
  'wake-up': 3785541600,
}
const motionReviewPoses: Record<string, number> = {
  crouch: 1213509570,
  curl: 1789828050,
  lie: 3053403097,
  upright: 3533610709,
}

function fingerprint(data: unknown) {
  let hash = 2166136261
  for (const char of JSON.stringify(data)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
  return hash >>> 0
}

const previousRunAssets: Record<string, number> = {
  'run-start': 1965366272,
  'run-loop': 150215141,
  'run-stop': 170230082,
}
const spinPushClips = new Set(['spin-push-start','spin-push-loop','spin-push-stop'])
const slowPushNames: Record<string, string> = { 'push-start':'PushStart', 'push-loop':'PushLoop', 'push-stop':'PushStop' }
const slowPushClips = new Set(Object.keys(slowPushNames))
const hugStarClips = new Set(['hug-star','hug-star-in','hug-star-out'])
const originalHugStarClips = new Map([
  ['hug-star', 822275284],
  ['hug-star-in', 2908701749],
  ['hug-star-out', 3250513703],
])

function hasSpinPushAssets(project: Project) {
  return project.poses.some(pose => pose.id === 'spin-push') ||
    project.clips.some(clip => clip.id === 'spin-push' || spinPushClips.has(clip.id))
}

function addBundledSpinPush(project: Project) {
  project.poses.push(structuredClone(poses.find(pose => pose.id === 'spin-push')!))
  project.clips.push(...structuredClone(clips.filter(clip => spinPushClips.has(clip.id))))
}

function upgradeBundledPushLabels(project: Project) {
  // Add the restored motion to saved 0.3.0 projects that use the bundled rig and graph.
  if (fingerprint(project.rig) !== 691687915 || fingerprint(project.graph) !== 3093566964 || hasSpinPushAssets(project)) return
  const pose = project.poses.find(asset => asset.id === 'push')
  if (pose?.name === '推东西') pose.name = '慢慢推'
  for (const clip of project.clips) {
    if (slowPushClips.has(clip.id) && clip.name === slowPushNames[clip.id]) {
      clip.name = clips.find(asset => asset.id === clip.id)!.name
    }
  }
  addBundledSpinPush(project)
  project.graph = structuredClone(defaultProject.graph)
}

function upgradeBundledHugStar(project: Project) {
  // Add the 0.3.2 state and clips only when the saved rig still matches the bundled one.
  if (fingerprint(project.rig) !== 691687915) return
  const graph = fingerprint(project.graph)
  const savedClips = project.clips.filter(clip => hugStarClips.has(clip.id))
  if (savedClips.length === hugStarClips.size && project.graph.states.some(state => state.id === 'hug-star')) {
    // The hold and both transitions share endpoints. Upgrade them together to preserve those seams.
    if (graph === 3323287048 && savedClips.every(clip => fingerprint(clip) === originalHugStarClips.get(clip.id))) {
      project.clips = project.clips.map(clip => hugStarClips.has(clip.id)
        ? structuredClone(clips.find(asset => asset.id === clip.id)!)
        : clip)
    }
    return
  }
  if (graph === 2839588233 || graph === 3093566964 || graph === 2172607742) project.graph = structuredClone(defaultProject.graph)
  else if (graph !== 3323287048) return
  for (const id of hugStarClips) {
    if (!project.clips.some(clip => clip.id === id)) {
      project.clips.push(structuredClone(clips.find(clip => clip.id === id)!))
    }
  }
}

function upgradeBundledLocomotion(project: Project) {
  // Replace the pose, clips and graph together only when the saved movement is still bundled.
  if (fingerprint(project.rig) !== 1373272571 || fingerprint(project.graph) !== 2172607742) return
  if (fingerprint(project.poses.find(pose => pose.id === 'run') ?? null) !== 1054137200) return
  if (hasSpinPushAssets(project) || project.poses.some(pose => pose.id === 'push') ||
      project.clips.some(clip => clip.id === 'push' || slowPushClips.has(clip.id))) return
  for (const [id, previous] of Object.entries(previousRunAssets)) {
    if (fingerprint(project.clips.find(clip => clip.id === id) ?? null) !== previous) return
  }
  project.rig = structuredClone(defaultProject.rig)
  project.graph = structuredClone(defaultProject.graph)
  project.poses = [
    ...project.poses.map(pose => pose.id === 'run' ? structuredClone(poses.find(asset => asset.id === 'run')!) : pose),
    structuredClone(poses.find(pose => pose.id === 'push')!),
  ]
  project.clips = [
    ...project.clips.map(clip => Object.hasOwn(previousRunAssets, clip.id) ? structuredClone(clips.find(asset => asset.id === clip.id)!) : clip),
    ...structuredClone(clips.filter(clip => slowPushClips.has(clip.id))),
  ]
  addBundledSpinPush(project)
}

export function upgradeBundledClips(project: Project) {
  for (const clip of project.clips) {
    if (clip.id === 'walk-loop' && clip.duration === 880 && fingerprint(clip.tracks) === 771762453) {
      clip.tracks = structuredClone(clips.find(item => item.id === clip.id)!.tracks)
    }
    const oldKeys = oldTrackKeys[clip.id]
    if (!oldKeys) continue
    const revised = clips.find(item => item.id === clip.id)!
    for (const track of clip.tracks) {
      const oldHash = oldKeys[`${track.part}.${track.channel}`]
      if (!oldHash || fingerprint(track.keys) !== oldHash) continue
      const replacement = revised.tracks.find(row => row.part === track.part && row.channel === track.channel)!
      track.keys = structuredClone(replacement.keys)
    }
  }
  const curl = project.poses.find(pose => pose.id === 'curl')
  if (curl) {
    const revised = poses.find(pose => pose.id === 'curl')!
    for (const [part, oldHash] of Object.entries(oldCurlEyePaths)) {
      const patch = curl.parts[part]
      if (patch?.path && fingerprint(patch.path) === oldHash) patch.path = revised.parts[part].path
    }
  }
  // The 0.2.0 repairs change connected tracks together. Preserve authored variations.
  for (const clip of project.clips) {
    const before = motionReviewClips[clip.id]
    if (before && fingerprint(clip.tracks) === before) {
      clip.tracks = structuredClone(clips.find(asset => asset.id === clip.id)!.tracks)
    }
    if (clip.id === 'sleep-marks' && clip.startPose === 'stand' && clip.endPose === 'stand' && fingerprint(clip.tracks) === 138601745) {
      clip.startPose = clip.endPose = 'curl'
    }
  }
  for (const pose of project.poses) {
    const before = motionReviewPoses[pose.id]
    if (before && fingerprint(pose.parts) === before) {
      pose.parts = structuredClone(poses.find(asset => asset.id === pose.id)!.parts)
    }
  }
  upgradeBundledLocomotion(project)
  upgradeBundledPushLabels(project)
  upgradeBundledHugStar(project)
  return project
}
