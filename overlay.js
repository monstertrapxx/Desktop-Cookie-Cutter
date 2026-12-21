import {createScene} from './scene.js'
import {wind, strike, hold, release, rest, WIND, STRIKE, RELEASE} from './stamp.js'

const scene = createScene(document.getElementById('stage'), document.getElementById('cutter'))
let model = null, playing = false, held = false, holding = false

function layout() {
  scene.layout(innerWidth, devicePixelRatio || 1)
  if (!playing && !held) scene.render(rest())
}

function play(duration, timeline) {
  return new Promise(resolve => {
    const started = performance.now()
    playing = true
    const tick = now => {
      const t = Math.min(duration, now - started)
      scene.render(timeline(t))
      if (t < duration) return requestAnimationFrame(tick)
      playing = false
      resolve()
    }
    requestAnimationFrame(tick)
  })
}

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

async function strikeIn({png, rect, fromHidden}) {
  held = true
  const bitmap = await createImageBitmap(new Blob([png], {type: 'image/png'}))
  scene.setPiece(bitmap, rect)
  await play(reduced() ? 1 : STRIKE, t => strike(t, fromHidden))
  // hang there holding the piece until the save window has been dealt with
  holding = true
  const started = performance.now()
  const tick = now => { if (!holding) return; scene.render(hold(now - started)); requestAnimationFrame(tick) }
  requestAnimationFrame(tick)
  desktop.send('held')
}

async function letGo({saved}) {
  holding = false
  await play(reduced() ? 1 : RELEASE, t => release(t, saved))
  scene.clearPiece()
  held = false
  scene.render(rest())
  desktop.send('done')
}

desktop.listen(async (type, data) => {
  if (type === 'model') {
    if (data.points) model = {...model, points: data.points}
    model = {...model, size: data.size, angle: data.angle}
    scene.setModel(model)
    layout()
  }
  if (type === 'wind') {
    held = true
    await play(reduced() ? 1 : WIND, wind)
    desktop.send('cleared')
  }
  if (type === 'strike') {
    try { await strikeIn(data) } catch (error) { holding = false; held = false; scene.clearPiece(); scene.render(rest()); desktop.send('held', String(error?.message || error)) }
  }
  if (type === 'release') await letGo(data)
  if (type === 'rest') { holding = false; held = false; scene.clearPiece(); if (!playing) scene.render(rest()) }
})

window.onpointerdown = e => { if (e.button === 0) { document.body.setPointerCapture(e.pointerId); desktop.send('drag', true) } }
window.onlostpointercapture = () => desktop.send('drag', false)
window.onpointerup = () => desktop.send('drag', false)
window.ondblclick = () => desktop.send('capture')
window.onwheel = e => desktop.send('wheel', {rotate: e.shiftKey, delta: Math.sign(e.deltaY || e.deltaX)})
window.onresize = layout
desktop.send('ready')
