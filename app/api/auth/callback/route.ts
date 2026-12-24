import { NextResponse } from 'next/server';
import { appOrigin } from '@/lib/auth/origin';
/** Account recovery uses emailed codes. Old callback links cannot mint sessions. */
export async function GET(request: Request) {
  return NextResponse.redirect(new URL('/auth/reset', appOrigin(request)), 303);
}
