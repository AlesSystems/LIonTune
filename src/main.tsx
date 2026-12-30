import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Overlay } from './interface/Overlay'
import { mountScene } from './scene/mountScene'
import './index.css'

mountScene(document.querySelector<HTMLCanvasElement>('#scene')!)

createRoot(document.querySelector('#root')!).render(
  <StrictMode>
    <Overlay />
  </StrictMode>,
)
