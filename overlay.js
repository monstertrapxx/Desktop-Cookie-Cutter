import {createScene} from './scene.js'
import {wind, strike, hold, release, rest, WIND, STRIKE, RELEASE} from './stamp.js'

const scene = createScene(document.getElementById('stage'), document.getElementById('cutter'))
let model = null, playing = false, held = false, holding = false, pressing = false, pressStart = 0
const PRESS = 360                       // the push into the screen is done by here; the pull-out follows

// Huge cutters draw at a slightly lower resolution rather than allocate enormous canvases.
// The window covers the whole display and never changes. The cutter's canvases are slid about inside it, so dragging
// and scaling cannot make the window flash or warp, and the canvas always sits exactly where the cutter is.
let origin = {x: 0, y: 0}                // where the canvases' top-left corner is on the desktop (what the piece is measured from)
function position() {
  if (!model || model.cx === undefined) return
  const w = model.width || innerWidth
  const x = Math.round(model.cx - w / 2 - screenX), y = Math.round(model.cy - w / 2 - screenY)
  origin = {x: x + screenX, y: y + screenY}
  for (const id of ['stage', 'cutter']) document.getElementById(id).style.transform = `translate(${x}px, ${y}px)`
}
// The window can report its position a moment after it was moved or shown (the first time most of all). Watch it, and slide the canvases
// again the moment it changes, so the cutter never sits off centre while the window settles.
let seenAt = [screenX, screenY], watchUntil = 0, watching = false
const watchWindow = now => {
  if (screenX !== seenAt[0] || screenY !== seenAt[1]) { seenAt = [screenX, screenY]; position() }
  if (now < watchUntil) requestAnimationFrame(watchWindow); else watching = false
}
// only needed while the window is settling (just shown, moved or changed display), so it stops by itself and the page is idle the rest of the time
function watch(ms = 2500) {
  watchUntil = performance.now() + ms
  if (!watching) { watching = true; requestAnimationFrame(watchWindow) }
}
watch()
function layout(width = innerWidth) {
  for (const id of ['stage', 'cutter']) { const c = document.getElementById(id); c.style.width = c.style.height = width + 'px' }
  position()
  scene.layout(width, Math.min(devicePixelRatio || 1, 3400 / width))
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

// The press starts the instant the cutter is double-clicked, while the screen is still being grabbed behind it.
function pressIn() {
  position()
  held = true; pressing = true; pressStart = performance.now()
  const tick = now => {
    if (!pressing) return
    scene.render(strike(Math.min(PRESS - 1, now - pressStart)))
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function strikeIn({png, rect, fromHidden}) {
  held = true
  const bitmap = await createImageBitmap(new Blob([png], {type: 'image/png'}))
  position()
  // `rect` is in desktop coordinates: measure it from the canvas the cutter is drawn on
  const local = {x: rect.x - origin.x, y: rect.y - origin.y, w: rect.w, h: rect.h}
  window.lastPiece = {rect: local, origin, width: model?.width, cx: model?.cx, cy: model?.cy}     // for checking by hand
  scene.setPiece(bitmap, local)
  if (pressing) {
    // already pushed in: wait for the press to finish if the picture was quicker than the push, then pull out
    const left = PRESS - (performance.now() - pressStart)
    if (left > 0) await sleep(left)
    pressing = false
    await play(reduced() ? 1 : STRIKE - PRESS, t => strike(PRESS + t))
  } else await play(reduced() ? 1 : STRIKE, t => strike(t, fromHidden))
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

// Size and rotation changes can arrive faster than the screen redraws: only the newest one is drawn, once per frame.
let pending = null
function applyModel() {
  const data = pending; pending = null
  if (!data) return
  if (data.points) model = {...model, points: data.points}
  model = {...model, size: data.size, angle: data.angle, width: data.width, cx: data.cx, cy: data.cy}
  scene.setModel(model)
  layout(data.width || innerWidth)
  warm()
}
// The first stamp used to stutter: the first time the cutter is pressed into the screen the graphics code compiles its shaders and
// uploads textures, which stalls the animation and the cutter jumps. Do that work once up front, in one task with nothing painted
// in between, using a blank 1px picture and the deepest part of the press.
let warmed = false
function warm() {
  if (warmed || playing || held || pressing || !model?.points) return
  warmed = true
  const blank = document.createElement('canvas'); blank.width = blank.height = 2
  try {
    const stage = document.getElementById('stage'), metal = document.getElementById('cutter')
    stage.style.opacity = metal.style.opacity = '0'
    scene.setPiece(blank, {x: 0, y: 0, w: 2, h: 2})
    for (const t of [0, 200, PRESS - 1, PRESS + 300]) scene.render(strike(t))
    scene.render(hold(0)); scene.render(release(100, true))
    scene.clearPiece()
    scene.render(rest())
    stage.style.opacity = metal.style.opacity = ''
  } catch (error) { warmed = true; document.getElementById('stage').style.opacity = document.getElementById('cutter').style.opacity = ''; try { scene.clearPiece() } catch {} }
}
desktop.listen(async (type, data) => {
  if (type !== 'model' && pending) applyModel()
  if (type === 'model') {
    const first = !pending
    pending = {...data, points: data.points || pending?.points || null}
    watch()
    if (first) requestAnimationFrame(applyModel)
  }
  if (type === 'move') { model = {...model, cx: data.cx, cy: data.cy}; position() }
  if (type === 'press') { watch(); pressIn() }
  if (type === 'wind') {
    held = true
    await play(reduced() ? 1 : WIND, wind)
    desktop.send('cleared')
  }
  if (type === 'strike') {
    try { await strikeIn(data) } catch (error) { pressing = false; holding = false; held = false; scene.clearPiece(); scene.render(rest()); desktop.send('held', String(error?.message || error)) }
  }
  if (type === 'release') await letGo(data)
  if (type === 'rest') { pressing = false; holding = false; held = false; scene.clearPiece(); if (!playing) scene.render(rest()) }
})

window.onpointerdown = e => { if (e.button === 0) { document.body.setPointerCapture(e.pointerId); desktop.send('drag', true) } }
window.onlostpointercapture = () => desktop.send('drag', false)
window.onpointerup = () => desktop.send('drag', false)
window.ondblclick = () => desktop.send('capture')
window.onwheel = e => { if (e.shiftKey) desktop.send('wheel', {rotate: true, delta: Math.sign(e.deltaY || e.deltaX)}) }     // Shift + scroll rotates; scrolling alone does nothing
window.onresize = () => layout(model?.width || innerWidth)
desktop.send('ready')
