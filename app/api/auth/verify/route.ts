import { NextResponse } from 'next/server';
import { verifyRequestAuth } from '@/lib/server/auth';
import { getDbCounts, getLibraryVersion } from '@/lib/server/db';
import type { VerifyAuthResponse } from '@/lib/sync/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 验证远端设备令牌与服务端连通状态 */
export async function GET(req: Request): Promise<NextResponse> {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const payload: VerifyAuthResponse = {
    ok: true,
    serverTime: Date.now(),
    libraryVersion: getLibraryVersion(),
    counts: getDbCounts(),
  };

  return NextResponse.json(payload);
}
