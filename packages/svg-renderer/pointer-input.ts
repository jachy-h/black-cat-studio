import { transformPoint } from '../animation-core/transforms.ts'
import type { Point } from '../animation-core/types.ts'

export function watchPointer(element: SVGSVGElement, scope: 'element' | 'window') {
  const document = element.ownerDocument
  const page = document.defaultView
  const source = scope === 'window' && page ? page : element
  const boundary = scope === 'window' ? document.documentElement : element
  let client: Point | undefined
  const move: EventListener = (input) => {
    const event = input as PointerEvent
    if (event.pointerType === 'mouse') client = [event.clientX, event.clientY]
  }
  const clear = () => { client = undefined }
  const leave: EventListener = (event) => { if ((event as PointerEvent).pointerType === 'mouse') clear() }
  source.addEventListener('pointermove', move, { passive: true })
  boundary.addEventListener('pointerenter', move, { passive: true })
  boundary.addEventListener('pointerleave', leave)
  source.addEventListener('pointercancel', leave)
  page?.addEventListener('blur', clear)
  return {
    point(reference: SVGGraphicsElement = element): Point | undefined {
      const screen = client && reference.getScreenCTM()
      if (!screen || !client) return
      const determinant = screen.a * screen.d - screen.b * screen.c
      if (!Number.isFinite(determinant) || determinant === 0) return
      const { a, b, c, d, e, f } = screen.inverse()
      const [x, y] = transformPoint([a, b, c, d, e, f], client)
      if (Number.isFinite(x) && Number.isFinite(y)) return [x, y]
    },
    dispose() {
      source.removeEventListener('pointermove', move)
      boundary.removeEventListener('pointerenter', move)
      boundary.removeEventListener('pointerleave', leave)
      source.removeEventListener('pointercancel', leave)
      page?.removeEventListener('blur', clear)
      clear()
    },
  }
}
