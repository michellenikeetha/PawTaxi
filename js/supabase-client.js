// js/supabase-client.js
//
// Central Supabase client. Fill in your project URL + anon key below —
// find them in Supabase Dashboard → Project Settings → API.
// The anon key is safe to expose in frontend code; row-level security
// (see supabase/schema.sql) controls what it can actually do.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export const SUPABASE_URL = "https://hhswziainorjffuiqrvs.supabase.co"; // e.g. https://xxxxx.supabase.co
export const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imhoc3d6aWFpbm9yamZmdWlxcnZzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODUwNzM0ODYsImV4cCI6MjEwMDY0OTQ4Nn0.WFHGI-MYMPhv3alsbNDqJ_z6tcPDnUV5qzuITDVhD6Q";

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
