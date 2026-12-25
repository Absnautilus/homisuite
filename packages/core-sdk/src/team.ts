import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './types/database'
import type {
  CoreRole,
  CreateOperatorStaffAccountInput,
  CreateTeamMemberWithCredentialsInput,
  CreateTeamMemberWithCredentialsResult,
  EmploymentStatus,
  HousekeepingDepartment,
  InviteTeamMemberInput,
  JobTitle,
  Membership,
  OperatorStaffProfile,
  Profile,
  ArchiveTeamMemberInput,
  GrantHousekeepingAccessInput,
  RevokeHousekeepingAccessInput,
  MemberPermissionStatus,
  ResetOperatorStaffPinInput,
  ResetTeamMemberPasswordInput,
  TeamMember,
  UpdateTeamMemberInput,
} from './types/domain'

type MembershipRow = Database['public']['Tables']['memberships']['Row']

function mapMembership(row: MembershipRow): Membership {
  return {
    id: row.id,
    profileId: row.profile_id,
    propertyId: row.property_id,
    organizationId: row.organization_id,
    roleId: row.role_id,
    status: row.status as Membership['status'],
    username: row.username,
  }
}

function mapProfile(row: Database['public']['Tables']['profiles']['Row']): Profile {
  return { id: row.id, fullName: row.full_name, avatarUrl: row.avatar_url }
}

function mapRole(row: Database['public']['Tables']['roles']['Row']): CoreRole {
  return {
    id: row.id,
    slug: row.slug,
    displayName: row.display_name,
    scope: row.scope as CoreRole['scope'],
    rank: row.rank,
  }
}

function mapJobTitle(row: Database['public']['Tables']['property_job_titles']['Row']): JobTitle {
  return { id: row.id, propertyId: row.property_id, name: row.name, active: row.active }
}

export async function getPropertyRoles(client: SupabaseClient<Database>): Promise<CoreRole[]> {
  const { data, error } = await client.from('roles').select('*').eq('scope', 'property').order('rank')
  if (error) throw error
  return (data ?? []).map(mapRole)
}

export async function getJobTitles(client: SupabaseClient<Database>, propertyId: string): Promise<JobTitle[]> {
  const { data, error } = await client
    .from('property_job_titles')
    .select('*')
    .eq('property_id', propertyId)
    .order('name')
  if (error) throw error
  return (data ?? []).map(mapJobTitle)
}

export async function getTeamMembers(client: SupabaseClient<Database>, propertyId: string): Promise<TeamMember[]> {
  const propertyResult = await client.from('properties').select('organization_id').eq('id', propertyId).maybeSingle()
  if (propertyResult.error) throw propertyResult.error
  if (!propertyResult.data) return []

  const membershipsResult = await client
    .from('memberships')
    .select('*')
    .or(`property_id.eq.${propertyId},organization_id.eq.${propertyResult.data.organization_id}`)
    .is('archived_at', null)
  if (membershipsResult.error) throw membershipsResult.error
  const memberships = membershipsResult.data ?? []
  if (memberships.length === 0) return []

  const profileIds = [...new Set(memberships.map((row) => row.profile_id))]
  const roleIds = [...new Set(memberships.map((row) => row.role_id))]
  const [profilesResult, rolesResult, detailsResult, titlesResult] = await Promise.all([
    client.from('profiles').select('*').in('id', profileIds),
    client.from('roles').select('*').in('id', roleIds),
    client.from('property_staff_details').select('*').eq('property_id', propertyId),
    client.from('property_job_titles').select('*').eq('property_id', propertyId),
  ])
  if (profilesResult.error) throw profilesResult.error
  if (rolesResult.error) throw rolesResult.error
  if (detailsResult.error) throw detailsResult.error
  if (titlesResult.error) throw titlesResult.error

  const profiles = new Map((profilesResult.data ?? []).map((row) => [row.id, mapProfile(row)]))
  const roles = new Map((rolesResult.data ?? []).map((row) => [row.id, mapRole(row)]))
  const details = new Map((detailsResult.data ?? []).map((row) => [row.profile_id, row]))
  const titles = new Map((titlesResult.data ?? []).map((row) => [row.id, mapJobTitle(row)]))

  // A profile can have both an org-wide and a direct membership reaching the
  // same property. Render it once, preferring the more specific direct row.
  const uniqueMemberships = [...memberships]
    .sort((left, right) => Number(right.property_id === propertyId) - Number(left.property_id === propertyId))
    .filter((row, index, rows) => rows.findIndex((candidate) => candidate.profile_id === row.profile_id) === index)

  return uniqueMemberships.flatMap((membershipRow) => {
    const profile = profiles.get(membershipRow.profile_id)
    const role = roles.get(membershipRow.role_id)
    if (!profile || !role) return []
    const detail = details.get(membershipRow.profile_id)
    return [{
      profile,
      membership: mapMembership(membershipRow),
      role,
      jobTitle: detail?.job_title_id ? titles.get(detail.job_title_id) ?? null : null,
      employmentStatus: (detail?.employment_status ?? 'active') as EmploymentStatus,
      housekeepingDepartment: (detail?.housekeeping_department ?? null) as HousekeepingDepartment | null,
    }]
  }).sort((left, right) => left.profile.fullName.localeCompare(right.profile.fullName))
}

export async function createJobTitle(client: SupabaseClient<Database>, propertyId: string, name: string): Promise<JobTitle> {
  const { data: userData } = await client.auth.getUser()
  const { data, error } = await client.from('property_job_titles').insert({
    property_id: propertyId,
    name: name.trim(),
    created_by: userData.user?.id ?? null,
  }).select('*').single()
  if (error) throw error
  return mapJobTitle(data)
}

export async function updateJobTitle(client: SupabaseClient<Database>, id: string, changes: { name?: string; active?: boolean }): Promise<void> {
  const { data, error } = await client.from('property_job_titles').update(changes).eq('id', id).select('id').maybeSingle()
  if (error) throw error
  if (!data) throw new Error('job_title_update_not_applied')
}

// client.functions.invoke()'s error on a non-2xx response is a
// FunctionsHttpError whose own .message is always the fixed string "Edge
// Function returned a non-2xx status code" -- the function's actual JSON
// error body (e.g. { error: "property_not_mapped" }) lives on .context,
// the raw Response, unread by default. Every caller here matches specific
// error codes out of the thrown message (see apps/web's readableError()),
// so surface the body's `error` field as the message instead of the
// library's generic one.
async function invokeErrorMessage(error: unknown): Promise<Error> {
  const context = (error as { context?: unknown } | null)?.context
  if (context instanceof Response) {
    try {
      const body = await context.clone().json()
      if (body && typeof (body as { error?: unknown }).error === 'string') {
        return new Error((body as { error: string }).error)
      }
    } catch {
      // response body wasn't JSON (or already consumed) -- fall through
    }
  }
  return error instanceof Error ? error : new Error(String(error))
}

export async function inviteTeamMember(client: SupabaseClient<Database>, input: InviteTeamMemberInput): Promise<void> {
  const { error } = await client.functions.invoke('invite-team-member', { body: input })
  if (error) throw await invokeErrorMessage(error)
}

export async function createTeamMemberWithCredentials(client: SupabaseClient<Database>, input: CreateTeamMemberWithCredentialsInput): Promise<CreateTeamMemberWithCredentialsResult> {
  const { data, error } = await client.functions.invoke('create-team-member-credentials', { body: input })
  if (error) throw await invokeErrorMessage(error)
  return data as CreateTeamMemberWithCredentialsResult
}

export async function resetTeamMemberPassword(client: SupabaseClient<Database>, input: ResetTeamMemberPasswordInput): Promise<void> {
  const { error } = await client.functions.invoke('reset-team-member-password', { body: input })
  if (error) throw await invokeErrorMessage(error)
}

// create-staff-account itself speaks 'hotelId' (the legacy identity table's
// own key), not Core's propertyId -- it resolves the mapping itself from
// propertyId when the caller has no staff_profiles row (the normal case
// from here), so this just passes propertyId straight through alongside
// role: 'operatore'.
export async function createOperatorStaffAccount(client: SupabaseClient<Database>, input: CreateOperatorStaffAccountInput): Promise<void> {
  const { error } = await client.functions.invoke('create-staff-account', {
    body: {
      role: 'operatore',
      propertyId: input.propertyId,
      name: input.fullName,
      department: input.department,
      username: input.username,
      pin: input.pin,
    },
  })
  if (error) throw await invokeErrorMessage(error)
}

// The read half of the operator-account management gap: an operatore has
// no `memberships` row, so getTeamMembers never sees it -- this is its own
// query against staff_profiles, gated by the same core_staff_manage_allowed
// check create-staff-account itself uses.
export async function listOperatorStaffProfiles(client: SupabaseClient<Database>, propertyId: string): Promise<OperatorStaffProfile[]> {
  const { data, error } = await client.rpc('list_operator_staff_profiles', { p_property_id: propertyId })
  if (error) throw error
  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    loginUsername: row.login_username ?? '',
    department: row.department as HousekeepingDepartment,
    active: row.active,
    onDuty: row.on_duty,
    lastSeenAt: row.last_seen_at,
  }))
}

export async function setOperatorStaffActive(client: SupabaseClient<Database>, staffProfileId: string, active: boolean): Promise<void> {
  const { data, error } = await client.rpc('set_operator_staff_active', { p_staff_profile_id: staffProfileId, p_active: active })
  if (error) throw error
  if (!data) throw new Error('operator_staff_active_update_not_applied')
}

// The PIN reset itself needs the Auth Admin API (updateUserById), so it's
// an edge function, not a plain RPC -- see that function's own header for
// why it can't reuse resetTeamMemberPassword.
export async function resetOperatorStaffPin(client: SupabaseClient<Database>, input: ResetOperatorStaffPinInput): Promise<void> {
  const { error } = await client.functions.invoke('reset-operator-staff-pin', { body: input })
  if (error) throw await invokeErrorMessage(error)
}

export async function grantHousekeepingAccess(client: SupabaseClient<Database>, input: GrantHousekeepingAccessInput): Promise<void> {
  const { error } = await client.functions.invoke('grant-housekeeping-access', { body: { ...input, action: 'grant' } })
  if (error) throw await invokeErrorMessage(error)
}

export async function revokeHousekeepingAccess(client: SupabaseClient<Database>, input: RevokeHousekeepingAccessInput): Promise<void> {
  const { error } = await client.functions.invoke('grant-housekeeping-access', { body: { ...input, action: 'revoke' } })
  if (error) throw await invokeErrorMessage(error)
}

// Read-only companion to grant/revokeHousekeepingAccess -- lets a caller
// with core.staff.manage see whether a membership currently has an active
// Housekeeping profile before rendering a toggle, instead of guessing.
// Calls guest_requests_staff_access_status() directly (a plain RPC, not
// the Edge Function) since it's pure read and needs no service-role step.
export async function getHousekeepingAccessStatus(client: SupabaseClient<Database>, membershipId: string): Promise<boolean> {
  const { data, error } = await client.rpc('guest_requests_staff_access_status', { p_membership_id: membershipId })
  if (error) throw error
  return data ?? false
}

// Generalizes the above for any module-scoped permission (dining.manage,
// shifts.manage, ...) instead of Housekeeping's own legacy-table bridge --
// see 20261008090000_member_permission_overrides.sql. grantedByRole true
// means the member already holds it through their role: nothing to
// revoke, the toggle should show on but disabled.
export async function getMemberPermissionStatus(client: SupabaseClient<Database>, membershipId: string, permissionSlug: string): Promise<MemberPermissionStatus> {
  const { data, error } = await client.rpc('member_permission_status', { p_membership_id: membershipId, p_permission_slug: permissionSlug })
  if (error) throw error
  const row = data?.[0]
  return { grantedByRole: row?.granted_by_role ?? false, grantedByOverride: row?.granted_by_override ?? false }
}

export async function grantMemberPermission(client: SupabaseClient<Database>, membershipId: string, permissionSlug: string): Promise<void> {
  const { error } = await client.rpc('grant_member_permission', { p_membership_id: membershipId, p_permission_slug: permissionSlug })
  if (error) throw error
}

export async function revokeMemberPermission(client: SupabaseClient<Database>, membershipId: string, permissionSlug: string): Promise<void> {
  const { error } = await client.rpc('revoke_member_permission', { p_membership_id: membershipId, p_permission_slug: permissionSlug })
  if (error) throw error
}

// Per-member MODULE ACCESS -- a distinct question from the permission
// overrides above (CAN this member enter the module at all, vs WHICH EXTRA
// capabilities they have once in). See 20261013120000_membership_module_access.sql.
// Absence of a row means access is allowed, so this defaults to true.
export async function getMemberModuleAccessStatus(client: SupabaseClient<Database>, membershipId: string, moduleSlug: string): Promise<boolean> {
  const { data, error } = await client.rpc('member_module_access_status', { p_membership_id: membershipId, p_module_slug: moduleSlug })
  if (error) throw error
  return data ?? true
}

export async function setMemberModuleAccess(client: SupabaseClient<Database>, membershipId: string, moduleSlug: string, enabled: boolean): Promise<void> {
  const { error } = await client.rpc('set_member_module_access', { p_membership_id: membershipId, p_module_slug: moduleSlug, p_enabled: enabled })
  if (error) throw error
}

// Archives a direct, property-scoped membership -- archive_team_member()
// (see 20260910140000_archive_team_member.sql) rejects an org-wide one,
// your own row, and any property you don't hold core.staff.manage on. The
// row and everything referencing it (job title, historical stays/requests,
// audit log entries) survive; it's just hidden from getTeamMembers and its
// status moves to 'suspended'.
export async function archiveTeamMember(client: SupabaseClient<Database>, input: ArchiveTeamMemberInput): Promise<void> {
  const { data, error } = await client.rpc('archive_team_member', { p_membership_id: input.membershipId })
  if (error) throw error
  if (!data) throw new Error('membership_archive_not_applied')
}

export async function updateTeamMember(client: SupabaseClient<Database>, input: UpdateTeamMemberInput): Promise<void> {
  if (input.roleId) {
    const { data, error } = await client.rpc('assign_membership_role', {
      p_membership_id: input.membershipId,
      p_new_role_id: input.roleId,
    })
    if (error) throw error
    if (!data) throw new Error('membership_role_update_not_applied')
  }

  if (input.membershipStatus) {
    const { data, error } = await client.from('memberships')
      .update({ status: input.membershipStatus })
      .eq('id', input.membershipId)
      .select('id')
      .maybeSingle()
    if (error) throw error
    if (!data) throw new Error('membership_status_update_not_applied')
  }

  if (input.jobTitleId !== undefined || input.employmentStatus !== undefined || input.housekeepingDepartment !== undefined) {
    const existing = await client.from('property_staff_details')
      .select('profile_id')
      .eq('property_id', input.propertyId)
      .eq('profile_id', input.profileId)
      .maybeSingle()
    if (existing.error) throw existing.error

    const changes = {
      ...(input.jobTitleId !== undefined ? { job_title_id: input.jobTitleId } : {}),
      ...(input.employmentStatus !== undefined ? { employment_status: input.employmentStatus } : {}),
      ...(input.housekeepingDepartment !== undefined ? { housekeeping_department: input.housekeepingDepartment } : {}),
    }
    const result = existing.data
      ? await client.from('property_staff_details').update(changes)
        .eq('property_id', input.propertyId).eq('profile_id', input.profileId)
        .select('profile_id').maybeSingle()
      : await client.from('property_staff_details').insert({
        property_id: input.propertyId,
        profile_id: input.profileId,
        ...changes,
      }).select('profile_id').maybeSingle()
    if (result.error) throw result.error
    if (!result.data) throw new Error('staff_details_update_not_applied')
  }
}
