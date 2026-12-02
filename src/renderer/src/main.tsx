import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { RuntimeBoundary } from './components/RuntimeBoundary'
import './styles/global.css'

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <RuntimeBoundary><App /></RuntimeBoundary>
  </StrictMode>
)
