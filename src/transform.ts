import type { Point } from '../packages/animation-core/types'

export type TransformChannel = 'position' | 'scale' | 'rotation' | 'pivot'
export type TransformHandle = TransformChannel | 'scale-x' | 'scale-y'
export type TransformValues = Partial<Record<TransformChannel, number | Point>>

export const subtract = ([x,y]:Point,[a,b]:Point): Point => [x-a,y-b]
export function transformPoint(matrix: DOMMatrixReadOnly, [x,y]: Point): Point {
  return [matrix.a*x+matrix.c*y+matrix.e,matrix.b*x+matrix.d*y+matrix.f]
}
export function transformVector(matrix: DOMMatrixReadOnly, [x,y]: Point): Point {
  return [matrix.a*x+matrix.c*y,matrix.b*x+matrix.d*y]
}

export function dragTransform(handle:TransformHandle, start:Point, end:Point, pivot:Point, partToParent:DOMMatrixReadOnly, scale:Point, snap:boolean): TransformValues {
  const delta = subtract(end,start)
  if (handle==='position') return {position:delta}
  if (handle==='rotation') {
    const before = Math.atan2(start[1]-pivot[1],start[0]-pivot[0])
    const after = Math.atan2(end[1]-pivot[1],end[0]-pivot[0])
    const angle = ((after-before)*180/Math.PI+540)%360-180
    return {rotation:snap ? Math.round(angle/15)*15 : angle}
  }
  const inverse = partToParent.inverse()
  if (handle==='pivot') {
    const offset = transformVector(inverse,delta)
    return {pivot:offset,position:subtract(delta,offset)}
  }
  const before = transformVector(inverse,subtract(start,pivot))
  const after = transformVector(inverse,subtract(end,pivot))
  const factor = (value:number) => Math.max(.05,Math.min(12,value))
  if (handle==='scale-x') return {scale:[scale[0]*(factor(after[0]/before[0])-1),0]}
  if (handle==='scale-y') return {scale:[0,scale[1]*(factor(after[1]/before[1])-1)]}
  const uniform = factor((before[0]*after[0]+before[1]*after[1])/(before[0]**2+before[1]**2))
  return {scale:scale.map(value=>value*(uniform-1)) as Point}
}
