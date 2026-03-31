import { useEffect } from 'react'
import { Canvas } from './components/Layout/Canvas'
import { Sidebar } from './components/Layout/Sidebar'
import { StatusBar } from './components/Layout/StatusBar'
import { FocusModeOverlay } from './components/Layout/FocusModeOverlay'
import { WelcomeModal } from './components/Tutorial/WelcomeModal'
import { TutorialOverlay } from './components/Tutorial/TutorialOverlay'
import { initializeIpcListeners, useOrbiterStore } from './stores/orbiter-store'

export default function App() {
  useEffect(() => {
    initializeIpcListeners()

    // Save session on window close
    const handleBeforeUnload = () => {
      useOrbiterStore.getState().saveSession()
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [])

  return (
    <div className="flex h-screen w-screen flex-col">
      <div className="flex flex-1 overflow-hidden">
        <Sidebar />
        <div className="relative flex-1">
          <Canvas />
          <FocusModeOverlay />
        </div>
      </div>
      <StatusBar />
      <WelcomeModal />
      <TutorialOverlay />
    </div>
  )
}
