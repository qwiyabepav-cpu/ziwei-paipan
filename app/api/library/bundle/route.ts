import { NextRequest, NextResponse } from 'next/server';
import { verifyRequestAuth } from '@/lib/server/auth';
import { getLibraryBundle } from '@/lib/server/library';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const sinceRaw = req.nextUrl.searchParams.get('since');
  let since = 0;
  if (sinceRaw !== null && sinceRaw.trim() !== '') {
    const parsed = Number(sinceRaw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return NextResponse.json({ error: '无效的 since 参数' }, { status: 400 });
    }
    since = Math.floor(parsed);
  }

  try {
    const bundle = getLibraryBundle(since);
    return NextResponse.json(bundle);
  } catch (err) {
    console.error('Library bundle error:', err);
    const message = err instanceof Error ? err.message : '获取资料库同步包失败';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
