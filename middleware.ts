import { NextRequest, NextResponse } from 'next/server';

const ALLOWED_METHODS = 'GET, POST, PUT, DELETE, OPTIONS';
const ALLOWED_HEADERS = 'Content-Type, Authorization';

function isAllowedOrigin(origin: string): boolean {
  const trimmed = origin.trim();
  if (!trimmed) return false;

  if (trimmed.startsWith('tauri://')) {
    return trimmed === 'tauri://localhost' || /^tauri:\/\/[a-z0-9.-]+(?::\d{1,5})?$/i.test(trimmed);
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'tauri.localhost' ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '[::1]' ||
    host === '::1' ||
    host.endsWith('.ts.net')
  ) {
    return true;
  }

  return (
    /^100\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host) ||
    /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(host)
  );
}

function applyCorsHeaders(res: NextResponse, origin: string | null, isPreflight: boolean): NextResponse {
  if (origin && isAllowedOrigin(origin)) {
    res.headers.set('Access-Control-Allow-Origin', origin);
    const existingVary = res.headers.get('Vary');
    if (!existingVary) {
      res.headers.set('Vary', 'Origin');
    } else if (!existingVary.split(',').map(v => v.trim().toLowerCase()).includes('origin')) {
      res.headers.set('Vary', `${existingVary}, Origin`);
    }
    res.headers.set('Access-Control-Allow-Methods', ALLOWED_METHODS);
    res.headers.set('Access-Control-Allow-Headers', ALLOWED_HEADERS);
    if (isPreflight) {
      res.headers.set('Access-Control-Max-Age', '86400');
    }
  }
  return res;
}

/** 为全部 /api/* 路由处理 CORS 预检与响应头 */
export function middleware(req: NextRequest): NextResponse {
  const origin = req.headers.get('origin');

  if (req.method === 'OPTIONS') {
    return applyCorsHeaders(new NextResponse(null, { status: 204 }), origin, true);
  }

  const res = NextResponse.next();
  return applyCorsHeaders(res, origin, false);
}

export const config = {
  matcher: '/api/:path*',
};
