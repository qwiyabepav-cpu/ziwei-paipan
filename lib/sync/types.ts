import type { BirthFormState } from '@/components/BirthForm';
import type { KnowledgeCitation } from '@/lib/ziwei/knowledge';
import type { SancaiInput } from '@/lib/ziwei/sancai';
import type { ZiweiChart } from '@/lib/ziwei/types';

/** 命盘卷宗记录（以 historyDedupKey 作为主键，支持软删除墓碑） */
export interface ChartRecord {
  chartKey: string;
  id: string;
  label: string;
  form: BirthFormState;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

/** 三才「人·地」档案记录 */
export interface SancaiRecord {
  chartKey: string;
  data: SancaiInput;
  updatedAt: number;
  deletedAt: number | null;
}

/** 单条持久化的 AI 解盘消息 */
export interface ChatMessageStored {
  role: 'user' | 'assistant';
  content: string;
  hidden?: boolean;
  sources?: KnowledgeCitation[];
  createdAt?: number;
}

/** 命盘 AI 解盘对话记录 */
export interface ChatThreadRecord {
  chartKey: string;
  messages: ChatMessageStored[];
  updatedAt: number;
  deletedAt: number | null;
}

/** 全局界面与偏好设置 */
export interface PreferenceRecord {
  key: string;
  value: unknown;
  updatedAt: number;
}

/** 典籍资料库文档元数据（含文本与原始 PDF/DOC/图片附件） */
export interface LibraryDocMeta {
  docId: string;
  relPath: string;
  category: string;
  title: string;
  ext: string;
  sizeBytes: number;
  mtimeMs: number;
  sha256: string;
  isText: boolean;
  excerpt: string;
  updatedAt: number;
  deletedAt: number | null;
}

/** 典籍资料库全文记录（仅文本类包含 contentMd） */
export interface LibraryDocFull extends LibraryDocMeta {
  contentMd: string;
}

/** 配对连接地址条目 */
export interface PairingUrlItem {
  label: string;
  url: string;
  kind: 'tailscale' | 'lan' | 'local';
}

/** 本机配对中心信息（仅本机回环可读） */
export interface PairingInfoResponse {
  token: string;
  urls: PairingUrlItem[];
  libraryVersion: number;
}

/** 服务端验通响应 */
export interface VerifyAuthResponse {
  ok: true;
  serverTime: number;
  libraryVersion: number;
  counts: {
    charts: number;
    libraryText: number;
    libraryAttachments: number;
  };
}

/** 增量拉取响应 */
export interface SyncPullResponse {
  serverTime: number;
  libraryVersion: number;
  charts: ChartRecord[];
  sancai: SancaiRecord[];
  chats: ChatThreadRecord[];
  preferences: PreferenceRecord[];
}

/** 增量推送请求体 */
export interface SyncPushPayload {
  charts?: ChartRecord[];
  sancai?: SancaiRecord[];
  chats?: ChatThreadRecord[];
  preferences?: PreferenceRecord[];
}

/** 增量推送响应 */
export interface SyncPushResponse {
  serverTime: number;
  accepted: {
    charts: number;
    sancai: number;
    chats: number;
    preferences: number;
  };
}

/** 资料库清单响应 */
export interface LibraryManifestResponse {
  libraryVersion: number;
  scannedAt: number;
  docs: LibraryDocMeta[];
}

/** 资料库离线文本同步包响应 */
export interface LibraryBundleResponse {
  libraryVersion: number;
  serverTime: number;
  docs: LibraryDocFull[];
  deletedIds: string[];
}

/** 资料库重新扫描响应 */
export interface LibraryScanResponse {
  libraryVersion: number;
  added: number;
  updated: number;
  deleted: number;
  total: number;
}

/** 生成与旧 localStorage 兼容的三才/对话键 */
export function buildProfileChartKey(chart: ZiweiChart): string {
  return `${chart.birthInfo.year}-${chart.birthInfo.month}-${chart.birthInfo.day}-${chart.birthInfo.hour}-${chart.birthInfo.isLateZi ? '1' : '0'}-${chart.birthInfo.gender}-${chart.birthInfo.name ?? ''}`;
}
