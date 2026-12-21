import { createRoot } from 'react-dom/client'
import { UndoProvider } from '@homisuite/ui'
import { LocaleProvider } from '../src/lib/i18n/locale-context'
import { ExperiencesFlow } from '../src/guest/experiences-flow'
import { setResolvedHotel } from '../src/lib/env'
import '../src/index.css'

localStorage.setItem('guest_locale', 'it')
setResolvedHotel('hotel', 'Demo')
createRoot(document.getElementById('root')).render(
  <LocaleProvider>
    <UndoProvider>
      <div className="hk-root hk-root--standalone">
        <ExperiencesFlow token="fixture" onSessionExpired={() => { throw Error('Session expired') }} />
      </div>
    </UndoProvider>
  </LocaleProvider>,
)
