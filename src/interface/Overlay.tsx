import { useEffect, useState } from 'react'
import type { Garage } from '../garage/garage'
import { onGarageKey, onPanelKey } from '../input/keyboard'
import { DeveloperPanel } from './DeveloperPanel'
import { GaragePanel } from './GaragePanel'
import { KeyGuide } from './KeyGuide'
import type { Readout } from './readout'
import { Speed } from './Speed'

/** The layer above the scene where on-screen text goes. */
export function Overlay({ readout, garage }: { readout: Readout; garage: Garage }) {
  const [garageOpen, setGarageOpen] = useState(false)
  useEffect(() => onGarageKey(window, () => setGarageOpen((open) => !open)), [])
  const [panelOpen, setPanelOpen] = useState(false)
  useEffect(() => onPanelKey(window, () => setPanelOpen((open) => !open)), [])

  return (
    <div className="pointer-events-none fixed inset-0 font-sans select-none">
      <KeyGuide />
      <Speed readout={readout} />
      {/* One column at the right edge. When there is too little height each panel scrolls. */}
      <div className="absolute top-3 right-3 bottom-3 flex w-72 flex-col gap-2">
        {garageOpen && <GaragePanel garage={garage} />}
        {panelOpen && <DeveloperPanel readout={readout} garage={garage} />}
      </div>
    </div>
  )
}
