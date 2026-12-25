'use client';

import { useRef, useState } from 'react';
import { useToast } from '@/lib/ui/toast';
import { signOutAndLeave } from './client';

export function useSignOut() {
  const [signingOut, setSigningOut] = useState(false);
  const pending = useRef(false);
  const toast = useToast();

  async function leave() {
    if (pending.current) return;
    pending.current = true;
    setSigningOut(true);
    const result = await signOutAndLeave();
    if (!result.ok) {
      toast.error(result.error);
      pending.current = false;
      setSigningOut(false);
    }
  }

  return { leave, signingOut };
}
