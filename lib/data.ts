import { isNeonHosted } from '@/lib/neon/config';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { cookies } from 'next/headers';

export async function getServerBusinessData() {
  if (isNeonHosted()) throw new Error("Legacy hosted data call is disabled in Neon mode.");
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL || '',
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '',
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        },
      },
    },
  );

  const { data, error } = await supabase.from('businesses').select('*').limit(5);

  if (error) {
    console.error('Supabase fetch error:', error.message);
  }

  return data ?? [];
}
