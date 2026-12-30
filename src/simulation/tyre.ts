/**
 * Combined-slip tyre force, solved for the end of the step.
 *
 * Longitudinal slip (surface speed minus ground speed) and lateral slip (minus
 * the sideways ground speed), each measured against its own slip at Peak grip,
 * form one vector of length σ. The force is D sin(C atan(B σ)) along that
 * vector, so it peaks at σ = 1, and driving, braking and cornering share it.
 * The sideways part is scaled by lateral.grip, which makes the limit an ellipse.
 *
 * The force changes the very slip it depends on, and near standstill by far
 * more than the slip itself within one step, so an explicit update oscillates.
 * Instead this finds the slip speed u left after the step, in both directions:
 *
 *   u + h · F(u / vRef) = s
 *
 * where s is the slip speed the step would end with if the tyre gave no force,
 * and h is the change in slip speed per newton over the step. With λ = F / σ
 * each component is s / (1 + h λ), which leaves one unknown, σ.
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
  const slip = (sigma: number) => {
    const gain = forcePerSlip(sigma)
    const x = longitudinal.slipSpeed / scaleX / (1 + (longitudinal.giveway * gain) / scaleX)
    const y =
      lateral.slipSpeed / scaleY / (1 + (lateral.giveway * lateral.grip * gain) / scaleY)
    return { x, y, gain, length: Math.hypot(x, y) }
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
  const { x, y, gain } = slip((low + high) / 2)
  return { longitudinal: gain * x, lateral: lateral.grip * gain * y }
}
