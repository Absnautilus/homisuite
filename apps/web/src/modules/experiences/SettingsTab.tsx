import { PartnerAccountsSection } from './PartnerAccountsSection'

interface SettingsTabProps {
  hotelId: string
  canManage: boolean
}

// No guest-preference tags here (Dining's SettingsTab's own tag vocabulary
// is a later iteration on top of its first version) -- Experiences' only
// settings-tab concern today is the partner accounts section.
export function SettingsTab({ hotelId, canManage }: SettingsTabProps) {
  return (
    <div className="page-stack">
      <PartnerAccountsSection hotelId={hotelId} canManage={canManage} />
    </div>
  )
}
