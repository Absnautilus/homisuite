import { createRoot } from 'react-dom/client'
import { UndoProvider } from '@homisuite/ui'
import { Dashboard } from '../src/pages/Dashboard'
import { supabase } from '../src/lib/supabase'
import '../src/styles.css'

// The dashboard only ever mounts signed in (AuthGate).
const session = { user: { id: '11111111-1111-1111-1111-111111111111', email: 'partner@example.test' } }
supabase.auth.getSession = async () => ({ data: { session }, error: null })

createRoot(document.getElementById('root')).render(
  <UndoProvider>
    <Dashboard />
  </UndoProvider>,
)
