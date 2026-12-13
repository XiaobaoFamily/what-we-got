import { createClient } from "@supabase/supabase-js";

// Public client identifier for What We Got. Access still requires Auth and household RLS.
export const supabase = createClient(
  "https://graqodlaoxkesshzqedm.supabase.co",
  "sb_publishable_PYLnBbonNfkCPWVOeFPzgQ_TPG-8AAp",
  { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } }
);
