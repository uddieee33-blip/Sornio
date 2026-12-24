import { isNeonHosted } from '@/lib/neon/config';
import { createBrowserClient } from '@supabase/ssr';

export function getBrowserSupabaseClient() {
  if (isNeonHosted()) throw new Error('Legacy hosted client is disabled in Neon mode.');
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL || '',
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '',
  );
}
