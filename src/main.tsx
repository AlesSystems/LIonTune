import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createKeyboard } from './input/keyboard'
import { Overlay } from './interface/Overlay'
import { mountScene } from './scene/mountScene'
import { createDriveSession, stockSetup } from './simulation/driveSession'
import './index.css'

/** Starts the drive once the physics engine has loaded. */
async function startDrive() {
  const canvas = document.querySelector<HTMLCanvasElement>('#scene')!
  const heldControls = createKeyboard()
  const session = await createDriveSession(stockSetup)
  mountScene(canvas, session, stockSetup.wheelRadius, heldControls)
}
void startDrive()

createRoot(document.querySelector('#root')!).render(
  <StrictMode>
    <Overlay />
  </StrictMode>,
)
