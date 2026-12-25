import { NextResponse } from 'next/server';
import { isNeonHosted, neonWritesEnabled } from '@/lib/neon/config';
import { NeonMutationRejected } from '@/lib/neon/server-gateway.mjs';
import { neonGateway, neonBoundClaims } from '@/lib/neon/hosted';
import { currentIdentity } from '@/lib/auth/identity';
import { COLLECTIONS, validRecord, type OperatingRecord } from '@/lib/sync/records';
const MAX_BYTES = 8 * 1024 * 1024;
function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'cache-control': 'no-store' },
  });
}
async function boundedBody(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) return {};
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BYTES) {
        await reader.cancel();
        throw new Error('body too large');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const joined = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.length;
  }
  return JSON.parse(new TextDecoder().decode(joined));
}
export async function GET() {
  if (isNeonHosted()) {
    const identity = await currentIdentity();
    if (!identity) return json({ ok: false, error: 'Sign in required.' }, 401);
    try {
      const snapshot = await neonGateway().readOperatingSnapshot(await neonBoundClaims(identity));
      return snapshot ? json({ ok: true, snapshot }) : json({ ok: false, error: 'Business records access denied.' }, 403);
    } catch { return json({ ok: false, error: 'Hosted records are temporarily unavailable.' }, 503); }
  }
  return json({ ok: false, error: 'No hosted storage configured. Local records are preserved.' }, 501);
}
async function mutate(request: Request, reset: boolean) {
  if (!isNeonHosted() || !neonWritesEnabled() || reset) return json({ ok: false, error: 'Hosted changes are not yet available. Local records are preserved.' }, 503);
  let payload: unknown;
  try {
    payload = await boundedBody(request);
  } catch {
    return json({ ok: false, error: 'Invalid or oversized sync request.' }, 413);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload))
    return json({ ok: false, error: 'Invalid business records.' }, 422);
  const p = payload as { generation?: unknown; changes?: unknown };
  if (!Number.isInteger(p.generation) || Number(p.generation) < 0)
    return json({ ok: false, error: 'Restore the business before uploading.' }, 422);
  if (
    !reset &&
    (!Array.isArray(p.changes) ||
      p.changes.length > 100000 ||
      p.changes.some((x: unknown) => {
        const row = x as {
          kind?: string;
          id?: string;
          data?: unknown;
          revision?: unknown;
        };
        return (
          !row ||
          ![...COLLECTIONS, 'settings'].includes(row.kind as never) ||
          typeof row.id !== 'string' ||
          row.id.length > 160 ||
          !row.data ||
          typeof row.data !== 'object' ||
          Array.isArray(row.data) ||
          !Number.isInteger(row.revision) ||
          Number(row.revision) < 0 ||
          !validRecord(row as OperatingRecord)
        );
      }))
  )
    return json({ ok: false, error: 'Invalid business records.' }, 422);
  if (isNeonHosted()) {
    const identity = await currentIdentity();
    if (!identity) return json({ ok: false, error: 'Sign in required.' }, 401);
    if (!['owner', 'manager'].includes(identity.role)) return json({ ok: false, error: 'Your current role cannot change these records.' }, 403);
    try {
      const claims = await neonBoundClaims();
      if (claims.userId !== identity.userId || claims.tenantId !== identity.tenantId || claims.role !== identity.role)
        return json({ ok: false, error: 'Sign in required.' }, 401);
      const snapshot = await neonGateway().syncOperatingRecords(claims, Number(p.generation), p.changes as unknown[]);
      return json({ ok: true, snapshot });
    } catch (error) {
      const status = error instanceof NeonMutationRejected ? error.status : 503;
      return json({ ok: false, error: status === 409
          ? 'This business changed on another device. Your local records are preserved; export them before resolving the conflict.'
          : 'The cloud refused these records. Your local records are preserved.' }, status);
    }
  }
  return json({ ok: false, error: 'No hosted storage configured.' }, 501);
}
export async function POST(request: Request) {
  return mutate(request, false);
}
export async function DELETE(request: Request) {
  return mutate(request, true);
}
