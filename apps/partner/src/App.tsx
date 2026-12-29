import { Directory } from './pages/Directory'
import { Route, Routes } from 'react-router-dom'
import { ResetPasswordPage } from './pages/ResetPasswordPage'
import { SignupScreen } from './pages/SignupScreen'
import { AuthGate } from './AuthGate'

export function App() {
  return (
    <Routes>
      <Route path="catalogo" element={<Directory />} />
      {/* Outside AuthGate on purpose, same reasoning as apps/web's own
          ResetPasswordPage route: this handles its own transient recovery
          session, reached straight from the invite/reset email link. */}
      <Route path="reimposta-password" element={<ResetPasswordPage />} />
      {/* Also outside AuthGate: a brand-new visitor has no session at all
          yet, so there's nothing for AuthGate's own signed-in/signed-out
          branch to gate here. */}
      <Route path="registrati" element={<SignupScreen />} />
      <Route path="*" element={<AuthGate />} />
    </Routes>
  )
}
