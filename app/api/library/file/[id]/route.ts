import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { verifyRequestAuth } from '@/lib/server/auth';
import { resolveLibraryFilePath } from '@/lib/server/library';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MIME_BY_EXT: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.md': 'text/markdown; charset=utf-8',
  '.markdown': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.zip': 'application/zip',
};

function encodeRFC5987(value: string): string {
  return encodeURIComponent(value).replace(
    /['()*!]/g,
    ch => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function nodeReadStreamToWeb(stream: fs.ReadStream): ReadableStream<Uint8Array> {
  let closed = false;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      stream.on('data', chunk => {
        if (closed) return;
        try {
          const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
          controller.enqueue(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
        } catch {
          closed = true;
          stream.destroy();
        }
      });
      stream.on('end', () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // Stream may already be closed
        }
      });
      stream.on('error', err => {
        if (closed) return;
        closed = true;
        try {
          controller.error(err);
        } catch {
          // Ignore controller error if closed
        }
      });
    },
    cancel() {
      closed = true;
      stream.destroy();
    },
  });
}

function parseByteRange(
  rangeHeader: string,
  totalSize: number
): { start: number; end: number } | 'unsatisfiable' | null {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return null;
  if (totalSize <= 0) return 'unsatisfiable';

  const [, startStr, endStr] = match;
  if (!startStr && !endStr) return 'unsatisfiable';

  if (!startStr) {
    const suffixLen = Number(endStr);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return 'unsatisfiable';
    const start = Math.max(0, totalSize - suffixLen);
    return { start, end: totalSize - 1 };
  }

  const start = Number(startStr);
  const end = endStr ? Math.min(Number(endStr), totalSize - 1) : totalSize - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= totalSize || start > end) {
    return 'unsatisfiable';
  }
  return { start, end };
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = verifyRequestAuth(req, { allowQueryToken: true });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await context.params;
  const resolved = resolveLibraryFilePath(id);
  if (!resolved) {
    return NextResponse.json({ error: '文件不存在或无权访问' }, { status: 404 });
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved.absPath);
  } catch {
    return NextResponse.json({ error: '文件读取失败' }, { status: 404 });
  }

  const totalSize = stat.size;
  const ext = path.extname(resolved.absPath).toLowerCase();
  const contentType = MIME_BY_EXT[ext] ?? 'application/octet-stream';
  const fileName = path.basename(resolved.doc.relPath);
  const contentDisposition = `inline; filename*=UTF-8''${encodeRFC5987(fileName)}`;

  const baseHeaders: Record<string, string> = {
    'Content-Type': contentType,
    'Content-Disposition': contentDisposition,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=60',
    ETag: `"${resolved.doc.sha256}"`,
  };

  const rangeHeader = req.headers.get('range');
  if (rangeHeader) {
    const parsedRange = parseByteRange(rangeHeader, totalSize);
    if (parsedRange === 'unsatisfiable') {
      return new Response(null, {
        status: 416,
        headers: {
          ...baseHeaders,
          'Content-Range': `bytes */${totalSize}`,
        },
      });
    }
    if (parsedRange) {
      const { start, end } = parsedRange;
      const chunkLength = end - start + 1;
      const webStream = nodeReadStreamToWeb(fs.createReadStream(resolved.absPath, { start, end }));
      return new Response(webStream, {
        status: 206,
        headers: {
          ...baseHeaders,
          'Content-Length': String(chunkLength),
          'Content-Range': `bytes ${start}-${end}/${totalSize}`,
        },
      });
    }
  }

  if (totalSize === 0) {
    return new Response(new Uint8Array(0), {
      status: 200,
      headers: {
        ...baseHeaders,
        'Content-Length': '0',
      },
    });
  }

  const webStream = nodeReadStreamToWeb(fs.createReadStream(resolved.absPath));
  return new Response(webStream, {
    status: 200,
    headers: {
      ...baseHeaders,
      'Content-Length': String(totalSize),
    },
  });
}
