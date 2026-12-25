import { isNeonHosted } from '@/lib/neon/config';
import { NeonRecovery } from '@/components/auth/neon-recovery';
import { redirect } from 'next/navigation';
import { BrandWordmark } from '@/components/ui/BrandLogo';
export default function PasswordResetPage() {
  if (!isNeonHosted()) redirect('/auth?error=local');
  return <main className="mx-auto w-full max-w-xl px-4 py-10"><BrandWordmark /><h1 className="mt-6 text-2xl font-bold">Recover your Sornio account</h1><NeonRecovery /></main>;
}
