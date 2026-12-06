import { NextRequest, NextResponse } from 'next/server';
import { verifyRequestAuth } from '@/lib/server/auth';
import { ensureLibraryScanned } from '@/lib/server/library';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const result = ensureLibraryScanned({ force: true });
    return NextResponse.json(result);
  } catch (err) {
    console.error('Library scan error:', err);
    const message = err instanceof Error ? err.message : '重新扫描资料库失败';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
