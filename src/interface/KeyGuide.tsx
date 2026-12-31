const KEYS = [
  ['W ↑', 'Accelerate'],
  ['S ↓', 'Brake, then reverse'],
  ['A D ← →', 'Steer'],
  ['Space', 'Handbrake'],
  ['M', 'Automatic or Manual'],
  ['E Q', 'Shift up, down'],
  ['C', 'Change view'],
  ['R', 'Reset'],
  ['Drag', 'Look around'],
  ['G', 'Garage'],
  ['P', 'Developer panel'],
] as const

export function KeyGuide() {
  return (
    <dl className="absolute top-3 left-3 grid grid-cols-[auto_auto] gap-x-3 rounded-lg bg-slate-950/60 px-3 py-2 text-xs leading-5 text-white">
      {KEYS.map(([key, action]) => (
        <div key={key} className="contents">
          <dt className="font-semibold whitespace-nowrap">{key}</dt>
          <dd className="text-slate-300">{action}</dd>
        </div>
      ))}
    </dl>
  )
}
