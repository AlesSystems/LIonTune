import { useEffect, useState } from 'react'
import { onPanelKey } from '../input/keyboard'
import { DeveloperPanel } from './DeveloperPanel'
import { KeyGuide } from './KeyGuide'
import type { Readout } from './readout'
import { Speed } from './Speed'

/** The layer above the scene where on-screen text goes. */
export function Overlay({ readout }: { readout: Readout }) {
  const [panelOpen, setPanelOpen] = useState(false)
  useEffect(() => onPanelKey(window, () => setPanelOpen((open) => !open)), [])

  return (
    <div className="pointer-events-none fixed inset-0 font-sans select-none">
      <KeyGuide />
      <Speed readout={readout} />
      {panelOpen && <DeveloperPanel readout={readout} />}
    </div>
  )
}
