import {createView, WALL} from './metal.js'

// Draws one frame of the desktop cutter: a 2D "stage" for everything that happens to the screen
// (groove, pit, shadows, the lifted piece) with the 3D metal cutter on top.
const LIGHT = {x: .55, y: .83}   // light comes from the top left, shadows fall to the bottom right

export function createScene(stageCanvas, cutterCanvas) {
  const g = stageCanvas.getContext('2d')
  const view = createView(cutterCanvas)
  let W = 1, dpr = 1, size = 300, angle = 0, points = null, image = null, rect = null

  function layout(width, ratio = 1) {
    if (Math.max(1, width) === W && ratio === dpr && stageCanvas.width) return     // resizing a canvas clears it: only when needed
    W = Math.max(1, width); dpr = ratio
    stageCanvas.width = stageCanvas.height = Math.round(W * dpr)
  }
  function setModel(model) {
    if (model.points) { points = model.points; view.setShape(points) }
    size = model.size; angle = model.angle
  }
  function setPiece(bitmap, r) { image = bitmap; rect = r; view.setPiece(bitmap, r, W, size) }
  function clearPiece() { view.clearPiece(); image?.close?.(); image = null; rect = null }

  // The outline in window pixels. `scale`/`up` place it on a plane that has been lifted off the screen.
  function outline(scale = 1, up = 0) {
    const a = angle * Math.PI / 180, c = Math.cos(a) * size, s = Math.sin(a) * size, mid = W / 2
    const p = new Path2D()
    points.forEach(([u, v], i) => {
      const x = mid + scale * (c * u - s * v), y = mid + scale * (s * u + c * v) - up * size
      i ? p.lineTo(x, y) : p.moveTo(x, y)
    })
    p.closePath()
    return p
  }
  const span = () => W / size
  const lifted = z => view.project(span(), z)

  function pit(depth) {
    g.save()
    g.clip(outline())
    g.drawImage(image, rect.x, rect.y, rect.w, rect.h)
    g.fillStyle = `rgba(0,0,0,${depth})`
    g.fillRect(0, 0, W, W)
    // the walls of the pit shade its floor, mostly along the edges the light is blocked by
    g.filter = `blur(${.014 * size}px)`
    g.translate(LIGHT.x * .008 * size, LIGHT.y * .008 * size)
    g.strokeStyle = `rgba(0,0,0,${Math.min(.4, depth * .9)})`
    g.lineWidth = .04 * size
    g.stroke(outline())
    g.restore()
  }

  // The lip of the hole: one fine line sitting exactly on the outline, dark where the wall is in shade (top left) and
  // bright where it catches the light (bottom right), so it reads as an edge in the screen instead of a glowing ring.
  function groove(a) {
    const px = Math.max(1, size / 260), R = size * .62, mid = W / 2
    const lit = g.createLinearGradient(mid - LIGHT.x * R, mid - LIGHT.y * R, mid + LIGHT.x * R, mid + LIGHT.y * R)
    lit.addColorStop(0, `rgba(0,0,0,${.5 * a})`)
    lit.addColorStop(.5, `rgba(0,0,0,${.1 * a})`)
    lit.addColorStop(1, `rgba(255,255,255,${.3 * a})`)
    g.save()
    g.lineJoin = 'round'
    g.filter = `blur(${.4 * px}px)`
    g.strokeStyle = lit
    g.lineWidth = 1.6 * px
    g.stroke(outline())
    g.restore()
  }

  // where the walls enter the screen they pinch it: a soft dark line hugging the outside of the outline, the same width all round
  function contact(amount) {
    g.save()
    g.lineJoin = 'round'
    const o = new Path2D(); o.rect(-W, -W, 3 * W, 3 * W); o.addPath(outline()); g.clip(o, 'evenodd')
    g.filter = `blur(${.004 * size + 1}px)`
    g.strokeStyle = `rgba(0,0,0,${.5 * amount})`
    g.lineWidth = .016 * size
    g.stroke(outline())
    g.restore()
  }

  function ripple(p) {
    g.save()
    g.lineJoin = 'round'
    const e = 1 - Math.pow(1 - p, 3)
    g.strokeStyle = `rgba(255,255,255,${.35 * (1 - p)})`
    g.lineWidth = 3.2 * (1 - p) + .6
    g.filter = 'blur(.6px)'
    g.stroke(outline(1 + .14 * e))
    g.restore()
  }

  // a soft shadow thrown onto the screen by something `lift` above it
  function shadow(lift, alpha, ring) {
    if (alpha <= .002) return
    const h = Math.max(0, lift), reach = (ring ? .04 + h * .22 : h * .22) * size, blur = (.006 + h * .06) * size + 1
    g.save()
    g.lineJoin = 'round'
    g.filter = `blur(${blur}px)`
    const steps = ring ? 5 : 1
    // the shadow of the wall falls outside the cutter only: its inside stays perfectly clear
    if (ring) { const o = new Path2D(); o.rect(-W, -W, 3 * W, 3 * W); o.addPath(outline()); g.clip(o, 'evenodd') }
    for (let k = 0; k < steps; k++) {
      const at = steps === 1 ? 1 : k / (steps - 1)
      g.save()
      g.translate(LIGHT.x * reach * at, LIGHT.y * reach * at)
      if (ring) {
        g.strokeStyle = `rgba(0,0,0,${alpha * .34 / Math.sqrt(steps) / (1 + h)})`
        g.lineWidth = (WALL.thickness * 2 + .004) * size
        g.stroke(outline())
      } else {
        g.fillStyle = `rgba(0,0,0,${alpha * .36 / (1 + h * .6)})`
        g.fill(outline())
      }
      g.restore()
    }
    g.restore()
  }

  function render(f) {
    if (!points) return
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, W, W)
    const ready = image && rect
    if (ready && f.pit > 0) pit(f.pit)
    if (f.groove > 0) groove(f.groove)
    if (f.ripple >= 0) ripple(f.ripple)
    if (f.sunk > 0) contact(f.sunk)
    shadow(f.cutter.lift, f.shadow, true)
    view.draw({pixels: Math.round(W * dpr), span: span(), angle, lift: f.cutter.lift, alpha: f.cutter.alpha, piece: ready && f.piece.visible ? {...f.piece, shade: f.pieceShade} : null})
  }

  return {layout, setModel, setPiece, clearPiece, render}
}
