import type { Patch, Point } from './types.ts'

export type Matrix = [number, number, number, number, number, number]

export const multiply = ([a, b, c, d, e, f]: Readonly<Matrix>, [g, h, i, j, k, l]: Readonly<Matrix>): Matrix =>
  [a*g+c*h, b*g+d*h, a*i+c*j, b*i+d*j, a*k+c*l+e, b*k+d*l+f]

export const translate = ([x, y]: Point): Matrix => [1, 0, 0, 1, x, y]

export const transformPoint = ([a, b, c, d, e, f]: Readonly<Matrix>, [x, y]: Point): Point =>
  [a*x+c*y+e, b*x+d*y+f]

export function localTransform(patch: Patch) {
  const [x, y] = patch.pivot as Point
  const [dx, dy] = patch.position as Point
  const [sx, sy] = patch.scale as Point
  const angle = (patch.rotation as number) * Math.PI / 180
  const cos = Math.cos(angle), sin = Math.sin(angle)
  return multiply(multiply(translate([x + dx, y + dy]), [cos*sx, sin*sx, -sin*sy, cos*sy, 0, 0]), translate([-x, -y]))
}
