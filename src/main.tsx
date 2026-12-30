import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createKeyboard, onViewKey } from './input/keyboard'
import { createMouseDrag } from './input/mouse'
import { Overlay } from './interface/Overlay'
import { createReadout } from './interface/readout'
import { createSetupPicker } from './interface/setupPicker'
import { mountScene } from './scene/mountScene'
import { createDriveSession, stockSetup } from './simulation/driveSession'
import './index.css'

const canvas = document.querySelector<HTMLCanvasElement>('#scene')!
const readout = createReadout(() => ({
  width: canvas.clientWidth,
  height: canvas.clientHeight,
  drawnWidth: canvas.width,
  drawnHeight: canvas.height,
}))
document.addEventListener('visibilitychange', () => {
  if (document.hidden) readout.hidden()
})
window.addEventListener('resize', readout.resized)
const setups = createSetupPicker()

/** Starts the drive once the physics engine has loaded. */
async function startDrive() {
  const heldControls = createKeyboard()
  const readDrag = createMouseDrag(canvas)
  const session = await createDriveSession(stockSetup)
  setups.connect(session)
  const { wheelRadius } = stockSetup
  const { switchView } = mountScene(
    canvas,
    session,
    wheelRadius,
    heldControls,
    readDrag,
    readout.frame,
  )
  onViewKey(window, switchView)
}
void startDrive()

createRoot(document.querySelector('#root')!).render(
  <StrictMode>
    <Overlay readout={readout} setups={setups} />
  </StrictMode>,
)
