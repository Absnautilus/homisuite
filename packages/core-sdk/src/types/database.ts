// Hand-maintained to mirror supabase/migrations/0001-0007 exactly (verified
// against a local Postgres 16 instance with the full migration chain
// applied). This sandbox has no Docker available, which is what
// `supabase gen types typescript` needs to introspect a project — so this
// file was written by hand instead of generated.
//
// Once this repo is connected to a real Supabase project, regenerate it for
// real and this file becomes disposable:
//   npx supabase gen types typescript --project-id <ref> > src/types/database.ts
// (or --db-url <connection-string> against any reachable Postgres, local or
// hosted — no Docker needed once a real project/db exists to point at).
//
// Nothing outside src/types should import this file directly — see
// src/types/domain.ts and each module's own file for the mapped, stable
// shapes the rest of the SDK actually exposes.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export interface Database {
  public: {
    Tables: {
      marketing_records: {
        Row: { id: string; body: Json; rev: number; created_at: string }
        Insert: { id: string; body: Json; rev: number }
        Update: { body: Json; rev: number }
        Relationships: []
      }
      portal_reports: {
        Row: { id: string; author: string; source: string; area: string; category: string; message: string; reply: boolean; image: string | null; created_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
      organizations: {
        Row: {
          id: string
          name: string
          slug: string
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          name: string
          slug: string
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          name?: string
          slug?: string
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      properties: {
        Row: {
          id: string
          organization_id: string
          name: string
          slug: string
          timezone: string
          status: string
          settings: Json
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          organization_id: string
          name: string
          slug: string
          timezone?: string
          status?: string
          settings?: Json
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          organization_id?: string
          name?: string
          slug?: string
          timezone?: string
          status?: string
          settings?: Json
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'properties_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: false
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
        ]
      }
      modules: {
        Row: {
          id: string
          slug: string
          display_name: string
          status: string
          guest_facing: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          slug: string
          display_name: string
          status?: string
          guest_facing?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          slug?: string
          display_name?: string
          status?: string
          guest_facing?: boolean
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      property_modules: {
        Row: {
          id: string
          property_id: string
          module_id: string
          enabled: boolean
          plan: string | null
          settings: Json
          testing_access: boolean
          guest_enabled: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          property_id: string
          module_id: string
          enabled?: boolean
          plan?: string | null
          settings?: Json
          testing_access?: boolean
          guest_enabled?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          property_id?: string
          module_id?: string
          enabled?: boolean
          plan?: string | null
          settings?: Json
          testing_access?: boolean
          guest_enabled?: boolean
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'property_modules_property_id_fkey'
            columns: ['property_id']
            isOneToOne: false
            referencedRelation: 'properties'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'property_modules_module_id_fkey'
            columns: ['module_id']
            isOneToOne: false
            referencedRelation: 'modules'
            referencedColumns: ['id']
          },
        ]
      }
      roles: {
        Row: {
          id: string
          slug: string
          display_name: string
          scope: string
          rank: number
          is_system: boolean
          created_at: string
        }
        Insert: {
          id?: string
          slug: string
          display_name: string
          scope: string
          rank?: number
          is_system?: boolean
          created_at?: string
        }
        Update: {
          id?: string
          slug?: string
          display_name?: string
          scope?: string
          rank?: number
          is_system?: boolean
          created_at?: string
        }
        Relationships: []
      }
      permissions: {
        Row: {
          id: string
          slug: string
          module_id: string | null
          created_at: string
        }
        Insert: {
          id?: string
          slug: string
          module_id?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          slug?: string
          module_id?: string | null
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'permissions_module_id_fkey'
            columns: ['module_id']
            isOneToOne: false
            referencedRelation: 'modules'
            referencedColumns: ['id']
          },
        ]
      }
      role_permissions: {
        Row: {
          role_id: string
          permission_id: string
        }
        Insert: {
          role_id: string
          permission_id: string
        }
        Update: {
          role_id?: string
          permission_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'role_permissions_role_id_fkey'
            columns: ['role_id']
            isOneToOne: false
            referencedRelation: 'roles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'role_permissions_permission_id_fkey'
            columns: ['permission_id']
            isOneToOne: false
            referencedRelation: 'permissions'
            referencedColumns: ['id']
          },
        ]
      }
      profiles: {
        Row: {
          id: string
          full_name: string
          avatar_url: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id: string
          full_name: string
          avatar_url?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          full_name?: string
          avatar_url?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      device_push_subscriptions: {
        Row: {
          id: string
          profile_id: string
          endpoint: string
          p256dh: string
          auth: string
          created_at: string
        }
        Insert: {
          id?: string
          profile_id: string
          endpoint: string
          p256dh: string
          auth: string
          created_at?: string
        }
        Update: {
          id?: string
          profile_id?: string
          endpoint?: string
          p256dh?: string
          auth?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'device_push_subscriptions_profile_id_fkey'
            columns: ['profile_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      memberships: {
        Row: {
          id: string
          profile_id: string
          property_id: string | null
          organization_id: string | null
          role_id: string
          status: string
          username: string | null
          archived_at: string | null
          invited_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          profile_id: string
          property_id?: string | null
          organization_id?: string | null
          role_id: string
          status?: string
          username?: string | null
          archived_at?: string | null
          invited_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          profile_id?: string
          property_id?: string | null
          organization_id?: string | null
          role_id?: string
          status?: string
          username?: string | null
          archived_at?: string | null
          invited_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'memberships_profile_id_fkey'
            columns: ['profile_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'memberships_property_id_fkey'
            columns: ['property_id']
            isOneToOne: false
            referencedRelation: 'properties'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'memberships_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: false
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'memberships_role_id_fkey'
            columns: ['role_id']
            isOneToOne: false
            referencedRelation: 'roles'
            referencedColumns: ['id']
          },
        ]
      }
      property_job_titles: {
        Row: {
          id: string
          property_id: string
          name: string
          active: boolean
          sees_full_queue: boolean
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          property_id: string
          name: string
          active?: boolean
          sees_full_queue?: boolean
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          name?: string
          active?: boolean
          sees_full_queue?: boolean
        }
        Relationships: []
      }
      property_staff_details: {
        Row: {
          property_id: string
          profile_id: string
          job_title_id: string | null
          employment_status: string
          housekeeping_department: string | null
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          property_id: string
          profile_id: string
          job_title_id?: string | null
          employment_status?: string
          housekeeping_department?: string | null
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          job_title_id?: string | null
          employment_status?: string
          housekeeping_department?: string | null
        }
        Relationships: []
      }
      guest_sessions: {
        Row: {
          id: string
          property_id: string
          reservation_id: string | null
          room_id: string | null
          guest_id: string | null
          verification_method: string
          verification_level: number
          token_hash: string
          issued_by_module_id: string | null
          expires_at: string
          revoked_at: string | null
          last_seen_at: string | null
          metadata: Json
          created_at: string
        }
        Insert: {
          id?: string
          property_id: string
          reservation_id?: string | null
          room_id?: string | null
          guest_id?: string | null
          verification_method: string
          verification_level: number
          token_hash: string
          issued_by_module_id?: string | null
          expires_at: string
          revoked_at?: string | null
          last_seen_at?: string | null
          metadata?: Json
          created_at?: string
        }
        Update: {
          id?: string
          property_id?: string
          reservation_id?: string | null
          room_id?: string | null
          guest_id?: string | null
          verification_method?: string
          verification_level?: number
          token_hash?: string
          issued_by_module_id?: string | null
          expires_at?: string
          revoked_at?: string | null
          last_seen_at?: string | null
          metadata?: Json
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'guest_sessions_property_id_fkey'
            columns: ['property_id']
            isOneToOne: false
            referencedRelation: 'properties'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'guest_sessions_issued_by_module_id_fkey'
            columns: ['issued_by_module_id']
            isOneToOne: false
            referencedRelation: 'modules'
            referencedColumns: ['id']
          },
        ]
      }
    }
    Views: Record<string, never>
    Functions: {
      submit_portal_report: {
        Args: { p_id: string; p_source: string; p_area: string; p_category: string; p_message: string; p_reply: boolean; p_image: string | null }
        Returns: undefined
      }
      has_property_access: {
        Args: { p_property_id: string }
        Returns: boolean
      }
      set_property_module_enabled: {
        Args: { p_property_id: string; p_module_id: string; p_enabled: boolean }
        Returns: undefined
      }
      set_property_module_guest_enabled: {
        Args: { p_property_id: string; p_module_id: string; p_enabled: boolean }
        Returns: undefined
      }
      has_organization_access: {
        Args: { p_organization_id: string }
        Returns: boolean
      }
      has_permission: {
        Args: { p_property_id: string; p_permission_slug: string }
        Returns: boolean
      }
      has_organization_permission: {
        Args: { p_organization_id: string; p_permission_slug: string }
        Returns: boolean
      }
      has_module: {
        Args: { p_property_id: string; p_module_slug: string }
        Returns: boolean
      }
      assign_membership_role: {
        Args: { p_membership_id: string; p_new_role_id: string }
        Returns: Database['public']['Tables']['memberships']['Row']
      }
      archive_team_member: {
        Args: { p_membership_id: string }
        Returns: Database['public']['Tables']['memberships']['Row']
      }
      role_assignment_allowed: {
        Args: {
          p_new_role_id: string
          p_property_id: string | null
          p_organization_id: string | null
          p_target_profile_id: string
        }
        Returns: boolean
      }
      guest_session_is_valid: {
        Args: { p_session_id: string; p_property_id: string; p_min_level: number }
        Returns: boolean
      }
      resolve_staff_login_identifier: {
        Args: { p_username: string; p_ip?: string | null }
        Returns: string[]
      }
      guest_requests_staff_access_status: {
        Args: { p_membership_id: string }
        Returns: boolean
      }
      list_operator_staff_profiles: {
        Args: { p_property_id: string }
        Returns: {
          id: string
          name: string
          login_username: string | null
          department: string
          active: boolean
          on_duty: boolean
          last_seen_at: string | null
        }[]
      }
      set_operator_staff_active: {
        Args: { p_staff_profile_id: string; p_active: boolean }
        Returns: boolean
      }
      member_permission_status: {
        Args: { p_membership_id: string; p_permission_slug: string }
        Returns: { granted_by_role: boolean; granted_by_override: boolean }[]
      }
      grant_member_permission: {
        Args: { p_membership_id: string; p_permission_slug: string }
        Returns: undefined
      }
      revoke_member_permission: {
        Args: { p_membership_id: string; p_permission_slug: string }
        Returns: undefined
      }
      member_module_access_status: {
        Args: { p_membership_id: string; p_module_slug: string }
        Returns: boolean
      }
      set_member_module_access: {
        Args: { p_membership_id: string; p_module_slug: string; p_enabled: boolean }
        Returns: undefined
      }
      claim_device_push_subscription: {
        Args: { p_endpoint: string; p_p256dh: string; p_auth: string }
        Returns: undefined
      }
      is_platform_admin: {
        Args: Record<string, never>
        Returns: boolean
      }
      platform_has_permission: {
        Args: { p_permission_slug: string }
        Returns: boolean
      }
      platform_mfa_satisfied: {
        Args: Record<string, never>
        Returns: boolean
      }
      platform_admin_self_status: {
        Args: Record<string, never>
        Returns: { is_admin: boolean; status: string | null; mfa_satisfied: boolean; permissions: string[] }[]
      }
      set_platform_admin_status: {
        Args: { p_platform_admin_id: string; p_status: string }
        Returns: undefined
      }
      platform_log_console_access: {
        Args: Record<string, never>
        Returns: undefined
      }
      platform_list_organizations: {
        Args: Record<string, never>
        Returns: { id: string; name: string; slug: string; created_at: string }[]
      }
      platform_list_properties: {
        Args: { p_organization_id: string }
        Returns: { id: string; organization_id: string; name: string; slug: string; status: string; timezone: string; created_at: string }[]
      }
      platform_list_property_modules: {
        Args: { p_property_id: string }
        Returns: { module_id: string; slug: string; display_name: string; enabled: boolean }[]
      }
      platform_set_module_status: {
        Args: { p_module_id: string; p_status: string }
        Returns: undefined
      }
      platform_set_module_testing_access: {
        Args: { p_module_id: string; p_property_id: string; p_enabled: boolean }
        Returns: undefined
      }
      platform_set_module_guest_facing: {
        Args: { p_module_id: string; p_enabled: boolean }
        Returns: undefined
      }
      platform_list_module_testing_access: {
        Args: { p_module_id: string }
        Returns: { property_id: string; property_name: string; organization_name: string; testing_access: boolean }[]
      }
      platform_list_audit_log: {
        Args: { p_limit?: number; p_offset?: number; p_property_id?: string | null }
        Returns: {
          id: string
          actor_profile_id: string | null
          actor_full_name: string | null
          action: string
          target_type: string | null
          target_id: string | null
          metadata: Json | null
          created_at: string
          property_id: string | null
          property_name: string | null
        }[]
      }
      platform_list_all_properties: {
        Args: Record<string, never>
        Returns: { id: string; name: string; organization_name: string }[]
      }
      platform_create_organization: {
        Args: { p_name: string; p_slug: string }
        Returns: string
      }
      platform_update_organization: {
        Args: { p_organization_id: string; p_name: string }
        Returns: undefined
      }
      platform_create_property: {
        Args: { p_organization_id: string; p_name: string; p_slug: string; p_timezone?: string }
        Returns: string
      }
      platform_update_property: {
        Args: { p_property_id: string; p_name: string; p_timezone: string; p_status: string }
        Returns: undefined
      }
      platform_set_property_module: {
        Args: { p_property_id: string; p_module_slug: string; p_enabled: boolean }
        Returns: undefined
      }
      platform_open_operational_session: {
        Args: { p_property_id: string; p_reason?: string | null }
        Returns: string
      }
      platform_close_operational_session: {
        Args: { p_session_id: string }
        Returns: undefined
      }
      platform_revoke_operational_session: {
        Args: { p_session_id: string }
        Returns: undefined
      }
      platform_my_operational_session: {
        Args: Record<string, never>
        Returns: {
          id: string
          property_id: string
          status: string
          reason: string | null
          opened_at: string
          expires_at: string
          acting_as_membership_id: string | null
          acting_as_full_name: string | null
          acting_as_role_display_name: string | null
        }[]
      }
      platform_log_operational_view: {
        Args: { p_session_id: string; p_module_slug: string }
        Returns: undefined
      }
      platform_list_operational_sessions: {
        Args: { p_limit?: number; p_offset?: number }
        Returns: {
          id: string
          platform_admin_id: string
          admin_full_name: string | null
          property_id: string
          property_name: string | null
          status: string
          reason: string | null
          opened_at: string
          expires_at: string
          closed_at: string | null
          closed_by_full_name: string | null
        }[]
      }
      platform_operational_action_allowed: {
        Args: { p_property_id: string; p_permission_slug: string }
        Returns: boolean
      }
      platform_list_property_team: {
        Args: { p_property_id: string }
        Returns: {
          membership_id: string
          profile_id: string
          full_name: string | null
          role_id: string
          role_slug: string
          role_display_name: string
          status: string
          username: string | null
          job_title_id: string | null
          job_title_name: string | null
          employment_status: string
          created_at: string
        }[]
      }
      platform_insert_team_membership: {
        Args: { p_property_id: string; p_profile_id: string; p_role_id: string; p_username: string; p_job_title_id?: string | null }
        Returns: string
      }
      platform_open_impersonation_session: {
        Args: { p_property_id: string; p_acting_as_membership_id: string; p_reason?: string | null }
        Returns: string
      }
      platform_impersonated_complete_guest_request: {
        Args: { p_guest_request_id: string; p_acting_as_membership_id: string }
        Returns: undefined
      }
      platform_update_team_membership: {
        Args: {
          p_membership_id: string
          p_role_id?: string | null
          p_job_title_id?: string | null
          p_employment_status?: string | null
          p_membership_status?: string | null
        }
        Returns: undefined
      }
      platform_archive_team_member: {
        Args: { p_membership_id: string }
        Returns: undefined
      }
      platform_reset_team_member_password: {
        Args: { p_membership_id: string }
        Returns: string
      }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
