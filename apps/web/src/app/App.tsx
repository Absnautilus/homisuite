import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { ShellLayout } from '../components/ShellLayout'
import { PageState } from '../components/PageState'
import { HomePage } from '../pages/HomePage'
import { HomeOrPlatformRedirect } from './HomeOrPlatformRedirect'
import { ModulesPage } from '../pages/ModulesPage'
import { InformationPage } from '../pages/InformationPage'
import { IntegrationsPage } from '../pages/IntegrationsPage'
import { TeamPage } from '../pages/TeamPage'
import { PartnerPage } from '../pages/PartnerPage'
import { SettingsPage } from '../pages/SettingsPage'
import { CoreRoomsPage, CoreStaysPage, CoreReservationsPage } from '../pages/HotelCorePages'
import { ResetPasswordPage } from '../pages/ResetPasswordPage'
import { PlatformProvider } from '../platform/PlatformContext'
import { PlatformLayout } from '../platform/PlatformLayout'
import { OperationalViewLayout } from '../platform/OperationalViewLayout'
import { OrganizationsPage } from '../platform/pages/OrganizationsPage'
import { OrganizationDetailPage } from '../platform/pages/OrganizationDetailPage'
import { PropertyDetailPage } from '../platform/pages/PropertyDetailPage'
import { AuditLogPage } from '../platform/pages/AuditLogPage'
import { SessionHistoryPage } from '../platform/pages/SessionHistoryPage'
import { ModulesPage as PlatformModulesPage } from '../platform/pages/ModulesPage'

const ReceptionPage = lazy(async () => {
  const module = await import('../modules/reception/ReceptionPage')
  return { default: module.ReceptionPage }
})

const HousekeepingModuleGate = lazy(async () => {
  const module = await import('../modules/housekeeping/HousekeepingModuleGate')
  return { default: module.HousekeepingModuleGate }
})

const DiningModuleGate = lazy(async () => {
  const module = await import('../modules/dining/DiningModuleGate')
  return { default: module.DiningModuleGate }
})

const ExperiencesModuleGate = lazy(async () => {
  const module = await import('../modules/experiences/ExperiencesModuleGate')
  return { default: module.ExperiencesModuleGate }
})

const SpecialsModuleGate = lazy(async () => {
  const module = await import('../modules/specials/SpecialsModuleGate')
  return { default: module.SpecialsModuleGate }
})

const TransfersModuleGate = lazy(async () => {
  const module = await import('../modules/transfers/TransfersModuleGate')
  return { default: module.TransfersModuleGate }
})

const SmartInboxPage = lazy(async () => {
  const module = await import('../modules/smart-inbox/SmartInboxPage')
  return { default: module.SmartInboxPage }
})

const ShiftPlannerPage = lazy(async () => {
  const module = await import('../modules/shifts/ShiftPlannerPage')
  return { default: module.ShiftPlannerPage }
})

const HousekeepingOpsPage = lazy(async () => {
  const module = await import('../modules/housekeeping-ops/HousekeepingOpsPage')
  return { default: module.HousekeepingOpsPage }
})

const CorePmsPage = lazy(async () => {
  const module = await import('../pages/CorePmsPage')
  return { default: module.CorePmsPage }
})

const MessagingPage = lazy(async () => {
  const module = await import('../modules/messaging/MessagingPage')
  return { default: module.MessagingPage }
})

export function App() {
  return (
    <Routes>
      {/* Outside ShellLayout on purpose: this page handles its own transient
          recovery session and must render before ModuleRuntimeContext's
          signed-in/profile/property checks ever get a say. */}
      <Route path="reimposta-password" element={<ResetPasswordPage />} />
      {/* Platform Admin console -- also outside ShellLayout/ModuleRuntimeContext,
          same reasoning: a Platform Admin with zero hotel memberships must
          never hit ModuleRuntimeContext's "no-property" dead end just to
          reach /admin. PlatformProvider is its own, separate runtime (see
          PlatformContext.tsx) -- nothing here reads or writes the hotel
          shell's active-property state. */}
      <Route path="admin" element={<PlatformProvider><PlatformLayout /></PlatformProvider>}>
        <Route index element={<OrganizationsPage />} />
        <Route path="organizations/:organizationId" element={<OrganizationDetailPage />} />
        <Route path="organizations/:organizationId/properties/:propertyId" element={<PropertyDetailPage />} />
        {/* Operational view -- the exact same shell real staff get
            (ShellLayout, reused unmodified, Team/Moduli/Impostazioni
            hidden), not a single isolated module page -- under an
            explicitly opened operational session (OperationalViewLayout
            itself enforces this, redirecting back here otherwise). Reuses
            the exact same lazy ShiftPlannerPage/HomePage the hotel shell
            route below renders for real staff -- only the data source
            feeding them differs (PlatformOperationalRuntimeProvider). */}
        <Route path="organizations/:organizationId/properties/:propertyId/view" element={<OperationalViewLayout />}>
          <Route element={<ShellLayout hidePlatformNav />}>
            <Route index element={<HomePage />} />
            <Route path="turni" element={<Suspense fallback={<PageState kind="loading" title="Caricamento Turni…" />}><ShiftPlannerPage /></Suspense>} />
            <Route path="dining" element={<Suspense fallback={<PageState kind="loading" title="Caricamento Ristorazione…" />}><DiningModuleGate /></Suspense>} />
            <Route path="experiences" element={<Suspense fallback={<PageState kind="loading" title="Caricamento Esperienze…" />}><ExperiencesModuleGate /></Suspense>} />
            <Route path="specials" element={<Suspense fallback={<PageState kind="loading" title="Caricamento Specials…" />}><SpecialsModuleGate /></Suspense>} />
            <Route path="housekeeping/*" element={<Suspense fallback={<PageState kind="loading" title="Caricamento Room Request…" />}><HousekeepingModuleGate /></Suspense>} />
          </Route>
        </Route>
        <Route path="modules" element={<PlatformModulesPage />} />
        <Route path="audit" element={<AuditLogPage />} />
        <Route path="sessions" element={<SessionHistoryPage />} />
      </Route>
      <Route element={<ShellLayout />}>
        <Route index element={<HomeOrPlatformRedirect />} />
        <Route path="messaggi" element={<Suspense fallback={<PageState kind="loading" title="Caricamento Messaggi…" />}><MessagingPage /></Suspense>} />
        <Route path="reception" element={<Suspense fallback={<PageState kind="loading" title="Caricamento Reception…" />}><ReceptionPage /></Suspense>} />
        <Route path="housekeeping/*" element={<Suspense fallback={<PageState kind="loading" title="Caricamento Room Request…" />}><HousekeepingModuleGate /></Suspense>} />
        <Route path="dining" element={<Suspense fallback={<PageState kind="loading" title="Caricamento Ristorazione…" />}><DiningModuleGate /></Suspense>} />
        <Route path="experiences" element={<Suspense fallback={<PageState kind="loading" title="Caricamento Esperienze…" />}><ExperiencesModuleGate /></Suspense>} />
        <Route path="specials" element={<Suspense fallback={<PageState kind="loading" title="Caricamento Specials…" />}><SpecialsModuleGate /></Suspense>} />
        <Route path="turni" element={<Suspense fallback={<PageState kind="loading" title="Caricamento Turni…" />}><ShiftPlannerPage /></Suspense>} />
        <Route path="housekeeping-ops" element={<Suspense fallback={<PageState kind="loading" title="Caricamento Housekeeping…" />}><HousekeepingOpsPage /></Suspense>} />
        <Route path="smart-inbox" element={<Suspense fallback={<PageState kind="loading" title="Caricamento Smart Inbox…" />}><SmartInboxPage /></Suspense>} />
        <Route path="transfer" element={<Suspense fallback={<PageState kind="loading" title="Caricamento Transfer…" />}><TransfersModuleGate /></Suspense>} />
        <Route path="modules" element={<ModulesPage />} />
        <Route path="informazioni" element={<InformationPage />} />
        <Route path="integrazioni" element={<IntegrationsPage />} />
        <Route path="team" element={<TeamPage />} />
        <Route path="partner" element={<PartnerPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="settings/rooms" element={<CoreRoomsPage />} />
        <Route path="settings/stays" element={<CoreStaysPage />} />
        <Route path="settings/reservations" element={<CoreReservationsPage />} />
        <Route path="settings/pms" element={<Suspense fallback={<PageState kind="loading" title="Caricamento Integrazione PMS…" />}><CorePmsPage /></Suspense>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
