import * as T from './node_modules/three/build/three.module.js'

// Everything is measured in "cutter units": 1 unit = the cutter's longest side.
// The cutting edge sits exactly on the outline, so what the cutter frames is what gets captured.
export const WALL = {height: .17, thickness: .0042, bead: .0078}
// Degrees. The cutter is seen from well above-front, like a product photo: you look into it and see the inside of the far
// wall and the outside of the near one. The cutting edge (the bottom of the wall) sits exactly on the outline that is captured,
// so the rim you see standing above it is simply the height of the wall. `ref` is the height that maps 1:1 onto the screen.
export const VIEW = {fov: 22, tilt: 28, ref: 0}
export const SPAN = {overlay: 2, preview: 1.4}  // units covered by the canvas edge to edge

const rad = Math.PI / 180
const distance = span => span / (2 * Math.tan(VIEW.fov / 2 * rad))

// Cross-section of the tin strip: [outward offset, height]. Doubled points make hard edges.
function section() {
  const {height: H, thickness: t, bead: r} = WALL
  const cz = H - r, cx = r, pts = []
  pts.push([0, 0], [0, 0], [0, H * .33], [0, H * .66], [0, cz])
  for (let a = 180; a >= -109.5; a -= 20.7) pts.push([cx + r * Math.cos(a * rad), cz + r * Math.sin(a * rad)])
  pts.push([t, cz - r * .94], [t, H * .55], [t, H * .25], [t, 0], [t, 0], [0, 0])
  pts.pop()
  return pts
}

function wallGeometry(points) {
  const n = points.length
  const pos = points.map(([x, y]) => [x, -y])
  let area = 0
  pos.forEach(([x, y], i) => { const [u, v] = pos[(i + 1) % n]; area += x * v - u * y })
  const turn = area > 0 ? 1 : -1                       // +1: counter-clockwise, outside is on the right
  const K = 2
  const normals = pos.map((_, i) => {
    let tx = 0, ty = 0                                 // smooth the tangent over a few samples
    for (let k = 1; k <= K; k++) {
      const a = pos[(i + n - k) % n], b = pos[(i + k) % n]
      tx += b[0] - a[0]; ty += b[1] - a[1]
    }
    const len = Math.hypot(tx, ty) || 1
    return [turn * ty / len, -turn * tx / len]
  })
  // The strip is bent from tin of one fixed thickness, so its width never changes. Concave bends are limited to a
  // radius larger than the wall's reach (see soften.js), so the offset never folds over itself and nothing needs thinning.
  const prof = section(), m = prof.length
  const vertices = new Float32Array(n * m * 3), indices = []
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      const o = (i * m + j) * 3
      const q = prof[j][0]
      vertices[o] = pos[i][0] + normals[i][0] * q
      vertices[o + 1] = pos[i][1] + normals[i][1] * q
      vertices[o + 2] = prof[j][1]
    }
    const k = (i + 1) % n
    for (let j = 0; j < m; j++) {
      const l = (j + 1) % m
      const a = i * m + j, b = k * m + j, c = i * m + l, d = k * m + l
      indices.push(a, b, c, c, b, d)
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.BufferAttribute(vertices, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

// A painted studio: bright softbox overhead, strip lights, and (because we look down at near-vertical
// walls) a patterned ground reflection, so the tin shows glints that travel around the outline.
function studio() {
  const w = 2048, h = 1024, c = document.createElement('canvas')
  c.width = w; c.height = h
  const g = c.getContext('2d')
  const sky = g.createLinearGradient(0, 0, 0, h)
  ;[[0, '#ffffff'], [.2, '#f6f9ff'], [.36, '#c4ced9'], [.45, '#6a7480'], [.5, '#2a2f37'], [.56, '#454d58'], [.66, '#5d6671'], [.8, '#717b87'], [1, '#98a2ad']]
    .forEach(([s, col]) => sky.addColorStop(s, col))
  g.fillStyle = sky; g.fillRect(0, 0, w, h)
  // vertical strip lights around the room
  const strips = [[.02, .035, 1], [.11, .02, .55], [.19, .05, .95], [.31, .018, .7], [.4, .06, 1], [.52, .025, .6], [.6, .045, .95], [.72, .02, .8], [.8, .06, 1], [.9, .03, .6]]
  for (const [x, wd, a] of strips) {
    const gr = g.createLinearGradient(0, h * .12, 0, h * .6)
    gr.addColorStop(0, `rgba(255,255,255,0)`); gr.addColorStop(.25, `rgba(255,255,255,${a})`); gr.addColorStop(.8, `rgba(255,255,255,${a * .8})`); gr.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = gr; g.fillRect(x * w, h * .12, wd * w, h * .48)
  }
  // ground reflection: wedges of light and shade by azimuth, concentrated at the nadir
  const wedges = [[0, .06, .95], [.06, .09, .16], [.15, .07, .8], [.22, .1, .28], [.32, .06, 1], [.38, .1, .12], [.48, .08, .85], [.56, .09, .3], [.65, .07, .95], [.72, .1, .18], [.82, .08, .8], [.9, .1, .3]]
  g.filter = 'blur(11px)'
  for (const [x, wd, a] of wedges) {
    const gr = g.createLinearGradient(0, h * .66, 0, h)
    const rgb = a > .5 ? '255,255,255' : '10,12,16'
    gr.addColorStop(0, `rgba(${rgb},0)`); gr.addColorStop(.45, `rgba(${rgb},${a > .5 ? a * .9 : (1 - a) * .85})`); gr.addColorStop(1, `rgba(${rgb},${a > .5 ? a : (1 - a) * .9})`)
    g.fillStyle = gr; g.fillRect(x * w, h * .66, wd * w, h * .34)
  }
  g.filter = 'none'
  const tex = new T.CanvasTexture(c)
  tex.mapping = T.EquirectangularReflectionMapping
  tex.colorSpace = T.SRGBColorSpace
  return tex
}

export function createView(canvas, {preserve = false} = {}) {
  const renderer = new T.WebGLRenderer({canvas, alpha: true, antialias: true, preserveDrawingBuffer: preserve})
  renderer.setClearColor(0, 0)
  renderer.localClippingEnabled = true
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(VIEW.fov, 1, .05, 30)
  scene.environment = studio()
  scene.environmentIntensity = 1.2
  const material = new T.MeshStandardMaterial({color: 0xe6eaef, metalness: 1, roughness: .16, side: T.DoubleSide,
    clippingPlanes: [new T.Plane(new T.Vector3(0, 0, 1), 0)]})   // the screen: nothing of the cutter shows below z = 0
  const key = new T.DirectionalLight(0xffffff, 1.6); key.position.set(-1.5, 2.2, 3); scene.add(key)
  const rim = new T.DirectionalLight(0xcfe0ff, .9); rim.position.set(2, -1, 2); scene.add(rim)
  const meshes = new WeakMap()
  let current = null, sized = 0

  // The cut-out piece is a flat textured card in the same scene, so the cutter's near wall can hide its edge
  // and it genuinely sits inside the walls.
  const pieceMaterial = new T.MeshBasicMaterial({transparent: true, depthWrite: false, side: T.DoubleSide, toneMapped: false})
  const pieceGroup = new T.Group(); pieceGroup.visible = false; scene.add(pieceGroup)
  let pieceMesh = null
  function setPiece(bitmap, rect, W, size) {
    clearPiece()
    const texture = new T.Texture(bitmap)
    texture.flipY = false; texture.premultiplyAlpha = false; texture.colorSpace = T.SRGBColorSpace; texture.minFilter = T.LinearFilter; texture.generateMipmaps = false
    texture.needsUpdate = true
    const geometry = new T.PlaneGeometry(1, 1)
    geometry.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2))
    pieceMaterial.map = texture; pieceMaterial.needsUpdate = true
    pieceMesh = new T.Mesh(geometry, pieceMaterial)
    pieceMesh.position.set((rect.x + rect.w / 2 - W / 2) / size, -(rect.y + rect.h / 2 - W / 2) / size, 0)
    pieceMesh.scale.set(rect.w / size, rect.h / size, 1)
    pieceMesh.renderOrder = 5
    pieceGroup.add(pieceMesh)
  }
  function clearPiece() {
    if (!pieceMesh) return
    pieceGroup.remove(pieceMesh)
    pieceMesh.geometry.dispose(); pieceMaterial.map?.dispose(); pieceMaterial.map = null
    pieceMesh = null; pieceGroup.visible = false
  }

  // A plane at height z appears bigger and shifted up (the camera looks from below). The base plane (z = 0) maps 1:1,
  // so the cutting edge lines up with the pixels that will be captured.
  function project(span, z = 0) {
    const D = distance(SPAN.overlay), d = D * Math.tan(VIEW.tilt * rad), s = D / Math.max(.05, D - (z - VIEW.ref))
    return {scale: s, up: d * (s - 1)}
  }

  function draw({pixels, span, angle = 0, lift = 0, alpha = 1, piece = null, tilt = VIEW.tilt, turn = null}) {
    if (!current) return
    // The camera's distance is fixed, so the cutter always has the same perspective whatever size the window happens to be;
    // a bigger or smaller window just shows more or less of the same picture.
    const D = distance(SPAN.overlay), d = D * Math.tan(tilt * rad)
    camera.fov = 2 * Math.atan(span / (2 * D)) / rad
    if (sized !== pixels) { renderer.setPixelRatio(1); renderer.setSize(pixels, pixels, false); sized = pixels }
    camera.position.set(0, -d, D)
    camera.rotation.set(0, 0, 0)
    camera.setViewOffset(pixels, pixels, 0, -d * pixels / span, pixels, pixels)
    camera.updateProjectionMatrix()
    current.rotation.z = -angle * rad
    current.position.set(0, 0, lift - VIEW.ref); material.clippingPlanes[0].constant = VIEW.ref + .0008
    current.rotation.x = 0
    if (turn !== null) {
      // library pictures: the camera stays still, looking straight down, and the cutter itself tips about its own middle
      const h = WALL.height / 2, a = -turn * rad
      current.rotation.x = a
      current.position.set(0, h * Math.sin(a), h * (1 - Math.cos(a)))
      material.clippingPlanes[0].constant = 5          // nothing is hidden below the screen in a picture of its own
    }
    const fade = alpha < .999
    if (material.transparent !== fade) { material.transparent = fade; material.needsUpdate = true }
    material.opacity = alpha
    current.visible = alpha > .004
    pieceGroup.visible = Boolean(piece && pieceMesh && piece.alpha > .002)
    if (pieceGroup.visible) {
      pieceGroup.position.set(piece.dx, 0, piece.lift - VIEW.ref)
      pieceGroup.rotation.z = -piece.rot * rad
      pieceMaterial.opacity = piece.alpha
      pieceMaterial.color.setScalar(1 - (piece.shade || 0))
    }
    renderer.render(scene, camera)
  }

  // Compile every shader the cut will need now, while nothing is moving, so the first cut does not stall in the middle of the press.
  let warmed = false
  function warm() {
    if (warmed || !current) return
    warmed = true
    const tiny = new T.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
    tiny.colorSpace = T.SRGBColorSpace; tiny.needsUpdate = true
    const dummy = new T.Mesh(new T.PlaneGeometry(1, 1), pieceMaterial), was = pieceMaterial.map, wasVisible = pieceGroup.visible
    pieceMaterial.map = tiny; pieceMaterial.needsUpdate = true
    pieceGroup.add(dummy); pieceGroup.visible = true
    try { renderer.compile(scene, camera) } catch {}
    pieceGroup.remove(dummy); dummy.geometry.dispose(); tiny.dispose()
    pieceMaterial.map = was; pieceMaterial.needsUpdate = true; pieceGroup.visible = wasVisible
  }

  function setShape(points) {
    if (current) scene.remove(current)
    if (!meshes.has(points)) {
      const mesh = new T.Mesh(wallGeometry(points), material)
      mesh.frustumCulled = false
      meshes.set(points, mesh)
    }
    current = meshes.get(points)
    scene.add(current)
    if (!preserve) warm()
  }

  return {setShape, setPiece, clearPiece, draw, project, canvas: renderer.domElement, renderer}
}

// One shared offscreen view for the library thumbnails.
let shared
export function preview(points, pixels = 260, tilt = VIEW.tilt) {
  shared ||= createView(document.createElement('canvas'), {preserve: true})
  shared.setShape(points)
  shared.draw({pixels, span: SPAN.preview, tilt: 0, turn: tilt})
  return shared.canvas.toDataURL('image/png')
}
