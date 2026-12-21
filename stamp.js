// The cut, as pure functions of time. Heights are in cutter units (1 = the cutter's longest side).
// Height 0 is the surface of the screen: anything of the cutter below it is clipped away, so as the cutter
// plunges its walls seem to disappear into the screen itself, over whatever happens to be there.
//
//   (the cutter never lifts: it stays where it is on the screen until the moment it is pushed down)
//   wind     only used where the cutter cannot stay visible during the capture: it blinks out, in place
//   strike   0     the cutter, still sitting where it was, is pushed straight down into the screen
//            240   fully inserted; a groove opens round the outline and the screen inside is pushed down
//            360   it pulls out with the cut-out stuck INSIDE it, leaving a pit where the piece was
//            960   it hangs there holding the piece (the save window opens now)
//   hold     idle bob while the save window is open
//   release  saved: the piece slips out and floats away.  cancelled: it is lowered back into its pit.
//            either way the cutter settles back down
export const DEPTH = .125
export const HOLD = .34
export const WIND = 50
export const STRIKE = 960
export const RELEASE = 760

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const span = (t, a, b) => clamp((t - a) / (b - a))
export const ease = {
  out: p => 1 - Math.pow(1 - p, 3),
  in: p => p * p * p,
  inOut: p => p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2,
  smooth: p => p * p * (3 - 2 * p)
}

const IDLE = {
  cutter: {lift: 0, alpha: 1}, shadow: 1,
  pit: 0, pieceShade: 0, groove: 0, ripple: -1, sunk: 0,
  piece: {visible: false, lift: 0, alpha: 1, rot: 0, dx: 0}
}
export const rest = () => structuredClone(IDLE)

export function wind(t) {
  return {...rest(), cutter: {lift: 0, alpha: t < 16 ? 1 : 0}, shadow: t < 16 ? 1 : 0}
}

// The cut-out is carried inside the cutter, up near the rim (the wall is .17 high), so it lines up with the outline you
// see instead of hanging down by the cutting edge and poking out below the near wall. It never goes below the screen.
const CARRY = .15
const sticky = lift => Math.max(0, lift + CARRY)

// `fromHidden`: the cutter had blinked out for the capture, so it reappears (in place) as the push begins.
export function strike(t, fromHidden = false) {
  const f = rest()
  const press = span(t, 0, 240), pull = span(t, 360, STRIKE)

  let lift
  if (t < 240) lift = -DEPTH * press * press * (2.2 - 1.2 * press)      // starts gently, speeds up into the screen
  else if (t < 360) lift = -DEPTH
  else lift = -DEPTH + (HOLD + DEPTH) * ease.inOut(pull)
  const shown = fromHidden ? ease.smooth(span(t, 0, 40)) : 1
  f.cutter = {lift, alpha: shown}
  f.shadow = shown
  f.sunk = clamp(-lift / DEPTH)

  // the screen reacts
  const dent = ease.out(span(t, 100, 280))
  const deepen = ease.smooth(span(t, 360, 490))
  f.groove = dent
  f.ripple = t >= 150 && t < 610 ? (t - 150) / 460 : -1
  f.pit = .2 * dent + (.44 - .2) * deepen
  f.pieceShade = .2 * dent * (1 - deepen)

  f.piece = {visible: t >= 360, lift: sticky(lift), alpha: 1, rot: 0, dx: 0}
  return f
}

// Hanging in the air with the piece, while the save window is open.
export function hold(t) {
  const f = strike(STRIKE)
  const bob = .008 * Math.sin(t / 380)
  f.cutter = {lift: HOLD + bob, alpha: 1}
  f.piece.lift = sticky(HOLD + bob)
  f.groove = .7
  return f
}

export function release(t, saved) {
  const f = hold(0)
  const p = span(t, 0, RELEASE), settle = ease.inOut(span(t, 0, 520))
  f.cutter = {lift: HOLD * (1 - settle), alpha: 1}
  f.sunk = 0
  const exit = span(t, 0, 620)
  if (saved) {
    f.piece = {visible: p < 1, lift: sticky(HOLD) + .4 * ease.out(exit), alpha: 1 - ease.smooth(span(exit, .3, 1)), rot: 5 * ease.out(exit), dx: .035 * ease.out(exit)}
  } else {
    const down = ease.inOut(span(t, 0, 520))
    f.piece = {visible: p < 1, lift: sticky(HOLD) * (1 - down), alpha: 1 - ease.smooth(span(t, 440, RELEASE)), rot: 0, dx: 0}
  }
  f.pit = .44 * (1 - ease.smooth(span(t, 300, RELEASE)))
  f.groove = .7 * (1 - ease.smooth(span(t, 200, RELEASE)))
  f.ripple = -1
  f.pieceShade = 0
  return f
}
