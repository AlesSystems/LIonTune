/**
 * Longitudinal tyre force from slip, solved for the end of the step.
 *
 * The force changes the very slip it depends on, and near standstill by far
 * more than the slip itself within one step, so an explicit update oscillates.
 * Instead this finds the slip speed u left after the step:
 *
 *   u + h · F(u / vRef) = s
 *
 * where s is the slip speed the step would end with if the tyre gave no force,
 * and h is the change in slip speed per newton over the step.
 */
export function solveTyreForce(
  s: number,
  h: number,
  vRef: number,
  peakForce: number,
  peakSlip: number,
  shape: number,
): number {
  // F = D sin(C atan(B κ)), with B chosen so the peak D falls at peakSlip.
  const stiffness = Math.tan(Math.PI / (2 * shape)) / peakSlip
  const force = (u: number) => peakForce * Math.sin(shape * Math.atan((stiffness * u) / vRef))

  // Stay on the gripping side of the peak whenever it has a solution.
  const target = Math.abs(s)
  const peak = peakSlip * vRef
  const grips = target <= peak + h * peakForce
  let low = grips ? 0 : peak
  let high = grips ? Math.min(peak, target) : target
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2
    if (middle + h * force(middle) < target) low = middle
    else high = middle
  }
  return Math.sign(s) * force((low + high) / 2)
}
