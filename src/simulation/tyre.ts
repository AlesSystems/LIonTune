/**
 * Combined-slip tyre force, solved for the end of the step.
 *
 * Longitudinal slip (surface speed minus ground speed) and lateral slip (minus
 * the sideways ground speed), each measured against its own slip at Peak grip,
 * form one vector (x, y) of length σ. The force's size is D sin(C atan(B σ)), so
 * it peaks at σ = 1, and driving, braking and cornering share it. Up to the peak
 * it points along (x, y), with the sideways part scaled by lateral.grip, which
 * makes the limit an ellipse.
 *
 * A sliding tyre's force instead opposes the way its contact patch really moves
 * over the ground, which is not along (x, y) when the two slips at Peak grip
 * differ. So past the peak the direction turns smoothly into the direction of
 * the slip speeds, arriving where σ is that of a locked wheel rolling straight.
 * lateral.grip likewise fades to 1 as the longitudinal slip alone goes from its
 * peak to that of a locked wheel. A wheel that only slides sideways keeps it.
 *
 * The force changes the very slip it depends on, and near standstill by far
 * more than the slip itself within one step, so an explicit update oscillates.
 * Instead this finds the slip speed u left after the step, in both directions:
 *
 *   u + h · F(u / vRef) = s
 *
 * where s is the slip speed the step would end with if the tyre gave no force,
 * and h is the change in slip speed per newton over the step. Each part of the
 * force is its own λ times u, so u = s / (1 + h λ). The λs follow from σ and,
 * past the peak, a little from the angle of the slip. So σ is found by
 * bisection, with a short fixed-point iteration for the angle inside it.
 */
export function solveTyreForce(
  longitudinal: { slipSpeed: number; giveway: number },
  lateral: { slipSpeed: number; giveway: number; grip: number },
  vRef: number,
  peakForce: number,
  peakSlipRatio: number,
  peakSlipAngle: number,
  shape: number,
): { longitudinal: number; lateral: number } {
  // B is chosen so the peak D falls at σ = 1.
  const stiffness = Math.tan(Math.PI / (2 * shape))
  const forcePerSlip = (sigma: number) =>
    peakForce *
    (sigma > 0 ? Math.sin(shape * Math.atan(stiffness * sigma)) / sigma : shape * stiffness)

  const scaleX = vRef * peakSlipRatio
  const scaleY = vRef * Math.tan(peakSlipAngle)
  // A locked wheel rolling straight has a slip ratio of 1.
  const lockedSigma = 1 / peakSlipRatio
  /** 0 up to the peak, rising smoothly to 1 at a locked wheel's slip. */
  const sliding = (sigma: number) => {
    const t = Math.min(1, Math.max(0, (sigma - 1) / (lockedSigma - 1)))
    return t * t * (3 - 2 * t)
  }

  /** The force, and the slip it leaves, if the slip's length were sigma. */
  const slip = (sigma: number) => {
    const gain = forcePerSlip(sigma)
    const turn = sliding(sigma)
    // What the sideways slip counts for in the direction, per scaleX of the other.
    const across = (1 - turn) * lateral.grip * scaleX + turn * scaleY
    // Force per slip speed along the wheel. It is exactly this up to the peak.
    let perSpeed = 1 / scaleX
    for (let i = 0; ; i++) {
      const stiffnessX = gain * perSpeed * scaleX
      const stiffnessY = (gain * perSpeed * across) / scaleY
      const x = longitudinal.slipSpeed / scaleX / (1 + longitudinal.giveway * stiffnessX / scaleX)
      const y = lateral.slipSpeed / scaleY / (1 + lateral.giveway * stiffnessY)
      const grip = lateral.grip + (1 - lateral.grip) * sliding(Math.abs(x))
      const direction = Math.hypot(x * scaleX, y * across)
      const next = direction > 0 ? Math.hypot(x, grip * y) / direction : perSpeed
      if (i === 20 || Math.abs(next - perSpeed) <= 1e-9 * perSpeed) {
        return {
          longitudinal: gain * next * scaleX * x,
          lateral: gain * next * across * y,
          length: Math.hypot(x, y),
        }
      }
      perSpeed = next
    }
  }

  // Stay on the gripping side of the peak whenever it has a solution.
  const grips = slip(1).length <= 1
  let low = grips ? 0 : 1
  let high = grips
    ? 1
    : Math.hypot(longitudinal.slipSpeed / scaleX, lateral.slipSpeed / scaleY)
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2
    if (slip(middle).length > middle) low = middle
    else high = middle
  }
  const force = slip((low + high) / 2)
  return { longitudinal: force.longitudinal, lateral: force.lateral }
}
