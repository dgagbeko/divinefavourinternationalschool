// Portal settings. Fill these in from Supabase: Project Settings > API.
// The "anon" (public) key is SAFE to publish: it can only do what the
// Row Level Security rules allow a signed-in user to do.
// NEVER put the service_role key here or anywhere in this repository.
window.PORTAL_CONFIG = {
  SUPABASE_URL: "https://YOUR-PROJECT-REF.supabase.co",
  SUPABASE_ANON_KEY: "YOUR-ANON-PUBLIC-KEY",
  // Where invitation and password-reset emails send people back to:
  PORTAL_URL: "https://www.divinefavourschool.com/portal/",
};
