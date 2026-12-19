import { createClient } from '@supabase/supabase-js'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '@/lib/env'

// Staff accounts are real Supabase Auth users (one auth.users row per
// staff_profiles row, created by the create-staff-account edge function),
// so this is a plain standalone client — unlike apps/guest's, there is no
// Core shell this app can ever be embedded inside.
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
