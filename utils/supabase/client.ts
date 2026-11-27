import { createBrowserClient } from '@supabase/ssr';
import { supabaseUrl, supabaseKey } from './env';

// Browser Supabase client (Supabase quickstart). Not used for app data: RLS blocks the browser key by design.
export const createClient = () => createBrowserClient(supabaseUrl!, supabaseKey!);
