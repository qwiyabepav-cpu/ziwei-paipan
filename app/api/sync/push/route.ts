import { NextResponse } from 'next/server';
import { verifyRequestAuth } from '@/lib/server/auth';
import { pushChanges } from '@/lib/server/db';
import { emitSyncEvent } from '@/lib/server/events';
import type {
  ChartRecord,
  ChatThreadRecord,
  PreferenceRecord,
  SancaiRecord,
  SyncPushPayload,
} from '@/lib/sync/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNullableFiniteNumber(value: unknown): value is number | null | undefined {
  return value === null || value === undefined || isFiniteNumber(value);
}

function isValidChartRecord(item: unknown): item is ChartRecord {
  return (
    isPlainObject(item) &&
    typeof item.chartKey === 'string' &&
    item.chartKey.length > 0 &&
    typeof item.id === 'string' &&
    typeof item.label === 'string' &&
    isPlainObject(item.form) &&
    isFiniteNumber(item.createdAt) &&
    isFiniteNumber(item.updatedAt) &&
    isNullableFiniteNumber(item.deletedAt)
  );
}

function isValidSancaiRecord(item: unknown): item is SancaiRecord {
  return (
    isPlainObject(item) &&
    typeof item.chartKey === 'string' &&
    item.chartKey.length > 0 &&
    isPlainObject(item.data) &&
    isFiniteNumber(item.updatedAt) &&
    isNullableFiniteNumber(item.deletedAt)
  );
}

function isValidChatThreadRecord(item: unknown): item is ChatThreadRecord {
  return (
    isPlainObject(item) &&
    typeof item.chartKey === 'string' &&
    item.chartKey.length > 0 &&
    Array.isArray(item.messages) &&
    isFiniteNumber(item.updatedAt) &&
    isNullableFiniteNumber(item.deletedAt)
  );
}

function isValidPreferenceRecord(item: unknown): item is PreferenceRecord {
  return (
    isPlainObject(item) &&
    typeof item.key === 'string' &&
    item.key.length > 0 &&
    'value' in item &&
    isFiniteNumber(item.updatedAt)
  );
}

function parsePushPayload(raw: unknown): SyncPushPayload | string {
  if (!isPlainObject(raw)) {
    return '同步负载必须是 JSON 对象';
  }

  const payload: SyncPushPayload = {};

  if (raw.charts !== undefined) {
    if (!Array.isArray(raw.charts) || !raw.charts.every(isValidChartRecord)) {
      return 'charts 字段格式无效';
    }
    payload.charts = raw.charts;
  }

  if (raw.sancai !== undefined) {
    if (!Array.isArray(raw.sancai) || !raw.sancai.every(isValidSancaiRecord)) {
      return 'sancai 字段格式无效';
    }
    payload.sancai = raw.sancai;
  }

  if (raw.chats !== undefined) {
    if (!Array.isArray(raw.chats) || !raw.chats.every(isValidChatThreadRecord)) {
      return 'chats 字段格式无效';
    }
    payload.chats = raw.chats;
  }

  if (raw.preferences !== undefined) {
    if (!Array.isArray(raw.preferences) || !raw.preferences.every(isValidPreferenceRecord)) {
      return 'preferences 字段格式无效';
    }
    payload.preferences = raw.preferences;
  }

  return payload;
}

/** 增量推送本地变更并在写入成功后广播 sync-updated SSE 事件 */
export async function POST(req: Request): Promise<NextResponse> {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '请求 JSON 无效' }, { status: 400 });
  }

  const parsed = parsePushPayload(body);
  if (typeof parsed === 'string') {
    return NextResponse.json({ error: parsed }, { status: 400 });
  }

  const result = pushChanges(parsed);
  const totalAccepted =
    result.accepted.charts +
    result.accepted.sancai +
    result.accepted.chats +
    result.accepted.preferences;

  if (totalAccepted > 0) {
    emitSyncEvent('sync-updated', {
      serverTime: result.serverTime,
      accepted: result.accepted,
    });
  }

  return NextResponse.json(result);
}
