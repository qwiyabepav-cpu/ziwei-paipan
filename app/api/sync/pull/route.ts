import { NextResponse } from 'next/server';
import { verifyRequestAuth } from '@/lib/server/auth';
import { pullChanges } from '@/lib/server/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 增量拉取命盘、三才、AI 对话与偏好设置 */
export async function GET(req: Request): Promise<NextResponse> {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const url = new URL(req.url, 'http://127.0.0.1');
  const rawSince = url.searchParams.get('since');
  let since = 0;

  if (rawSince !== null && rawSince.trim() !== '') {
    since = Number(rawSince);
    if (!Number.isFinite(since)) {
      return NextResponse.json({ error: 'since 参数无效' }, { status: 400 });
    }
  }

  return NextResponse.json(pullChanges(since));
}
