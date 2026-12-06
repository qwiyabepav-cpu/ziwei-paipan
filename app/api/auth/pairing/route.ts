import { NextResponse } from 'next/server';
import { getOrCreateSyncToken, getServerUrls, isLoopbackRequest, rotateSyncToken } from '@/lib/server/auth';
import { getLibraryVersion } from '@/lib/server/db';
import type { PairingInfoResponse } from '@/lib/sync/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function buildPairingResponse(token: string): PairingInfoResponse {
  return {
    token,
    urls: getServerUrls(),
    libraryVersion: getLibraryVersion(),
  };
}

/** 读取本机配对二维码信息（严格限制仅本机回环可访问） */
export async function GET(req: Request): Promise<NextResponse> {
  if (!isLoopbackRequest(req)) {
    return NextResponse.json({ error: '配对中心仅限本机回环地址访问' }, { status: 403 });
  }
  return NextResponse.json(buildPairingResponse(getOrCreateSyncToken()));
}

/** 轮换配对令牌（严格限制仅本机回环可操作） */
export async function POST(req: Request): Promise<NextResponse> {
  if (!isLoopbackRequest(req)) {
    return NextResponse.json({ error: '配对中心仅限本机回环地址操作' }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '请求 JSON 无效' }, { status: 400 });
  }

  if (
    typeof body !== 'object' ||
    body === null ||
    Array.isArray(body) ||
    (body as { action?: unknown }).action !== 'rotate'
  ) {
    return NextResponse.json({ error: '无效的操作指令，仅支持 action: "rotate"' }, { status: 400 });
  }

  const nextToken = rotateSyncToken();
  return NextResponse.json(buildPairingResponse(nextToken));
}
