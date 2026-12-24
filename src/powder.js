// Extra deceleration in m/s². Depth already contributes to drag and
// steering, so let a slow rider glide through open powder.
function bankDrag(speed, bank, clearance) {
  if (!bank) return 0
  const excess = Math.max(0, speed - 11)
  const powder = 0.08 * bank * excess

  // Keep the bank at the piste markers and the outer three metres
  // by a cliff or tree line. Ease into open snow over four metres.
  if (clearance >= 7) return powder
  const full = 0.5 * bank * bank * excess + 1.65 * bank
  const t = Math.max(0, clearance - 3) / 4
  return full + (powder - full) * t * t * (3 - 2 * t)
}

export function snowSurface({ course, x, s, y, speed, ice }) {
  const depth = course.depth(x, s)
  const width = course.width(s)
  // An open mountain has no course boundary. Use depth alone to
  // distinguish a packed line from powder anywhere in the valley.
  const open = width === Infinity
  const offset = open ? 0 : x - course.centre(s)
  const edge = open ? depth : Math.abs(offset) / width
  const bank = Math.min(1, Math.max(0, (edge - 0.66) / 0.34))
  let clearance = Infinity
  if (!open && bank) {
    const limit = course.width(s, Math.sign(offset))
    clearance = Math.min(Math.abs(offset) - width, limit - Math.abs(offset))
  }
  const resistance = typeof course.drag === 'function' ? course.drag(y) : course.drag
  return {
    bank,
    steering: 1 - 0.17 * depth,
    drag: ice ? 0.0032 : resistance + 0.0016 * depth,
    plough: bankDrag(speed, bank, clearance),
  }
}
