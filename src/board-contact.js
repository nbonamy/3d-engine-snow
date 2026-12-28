import { clamp } from './math.js'

// The view owns the weather-specific piste. Bind it to the player during
// the initial draw so sound can sample the current position before drawing
// the next frame, without putting rendering state in physics or replays.
export const boardPistes = new WeakMap()

// Normal steering twists the board up to 0.37 radians, even on a clean
// edge. A skid sweeps the tail farther across the direction of travel.
// Measure the sideways fraction so speed alone never breaks the edge free.
export function boardSkid({ slip = 0, speed = 0, drift = 0, braking = 0, pivot = 0 }) {
  const across = Math.abs(slip) / Math.max(4, speed)
  const slide = (across - 0.37) / 0.4
  const driftLoad = drift * Math.min(1, 2.4 * across)
  return clamp(Math.max(slide, driftLoad, braking, Math.sin(Math.PI * pivot)))
}
