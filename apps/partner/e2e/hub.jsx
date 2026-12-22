import { createRoot } from 'react-dom/client'
import { UndoProvider } from '@homisuite/ui'
import { Dashboard } from '../src/pages/Dashboard'
import '../src/styles.css'

createRoot(document.getElementById('root')).render(
  <UndoProvider>
    <Dashboard />
  </UndoProvider>,
)
