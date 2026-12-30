import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createKeyboard, onViewKey } from './input/keyboard'
import { createMouseDrag } from './input/mouse'
import { Overlay } from './interface/Overlay'
import { mountScene } from './scene/mountScene'
import { createDriveSession, stockSetup } from './simulation/driveSession'
import './index.css'

/** Starts the drive once the physics engine has loaded. */
async function startDrive() {
  const canvas = document.querySelector<HTMLCanvasElement>('#scene')!
  const heldControls = createKeyboard()
  const readDrag = createMouseDrag(canvas)
  const session = await createDriveSession(stockSetup)
  const { wheelRadius } = stockSetup
  const { switchView } = mountScene(canvas, session, wheelRadius, heldControls, readDrag)
  onViewKey(window, switchView)
}
void startDrive()

createRoot(document.querySelector('#root')!).render(
  <StrictMode>
    <Overlay />
  </StrictMode>,
)
