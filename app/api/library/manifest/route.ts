import { NextRequest, NextResponse } from 'next/server';
import { verifyRequestAuth } from '@/lib/server/auth';
import { getLibraryManifest, startLibraryWatcher } from '@/lib/server/library';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    startLibraryWatcher();
    const manifest = getLibraryManifest();
    return NextResponse.json(manifest);
  } catch (err) {
    console.error('Library manifest error:', err);
    const message = err instanceof Error ? err.message : '读取资料库清单失败';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
