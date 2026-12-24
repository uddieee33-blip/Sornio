import { hostedOperationUnavailable } from '@/lib/neon/unavailable';
export const dynamic = 'force-dynamic';
export function GET() { return hostedOperationUnavailable('Activation-key issuance'); }
export function POST() { return hostedOperationUnavailable('Activation-key issuance'); }
