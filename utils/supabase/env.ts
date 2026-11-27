// The quickstart names the browser key NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY; this project's .env.local has it as
// NEXT_PUBLIC_SUPABASE_ANON_KEY (same sb_publishable_ key). Accept either.
export const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
export const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
