import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 健康检查端点（供 Tauri / 客户端节点探测） */
export async function GET(): Promise<NextResponse> {
  return NextResponse.json({
    ok: true,
    version: '1.0.0',
    serverTime: Date.now(),
  });
}
