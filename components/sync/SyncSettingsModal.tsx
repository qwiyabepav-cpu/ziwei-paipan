'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PairingInfoResponse } from '@/lib/sync/types';
import {
  clientApiFetch,
  getClientSyncConfig,
  getPlatformInfo,
  listCachedFiles,
  openCachedFile,
  removeCachedFile,
  type CachedFileInfo,
  type PlatformInfo,
} from '@/lib/client/api';
import { encodePairingCode, generatePairingQrSvg } from '@/lib/client/qrcode';
import { useSyncEngine, type SyncStatus } from '@/lib/client/sync';
import { useTheme } from '@/components/ThemeProvider';

interface SyncSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

const STATUS_META: Record<SyncStatus, { label: string; dotClass: string }> = {
  online: { label: '已连接同步', dotClass: 'dot-online' },
  syncing: { label: '正在同步…', dotClass: 'dot-syncing' },
  offline: { label: '离线模式（本地可用）', dotClass: 'dot-offline' },
  unpaired: { label: '未配对主机', dotClass: 'dot-unpaired' },
  error: { label: '同步异常', dotClass: 'dot-error' },
};

function formatTimeLabel(ts: number | null): string {
  if (!ts) return '尚未同步';
  try {
    return new Date(ts).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '已同步';
  }
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const el = document.createElement('textarea');
  el.value = text;
  el.style.position = 'fixed';
  el.style.opacity = '0';
  document.body.appendChild(el);
  el.select();
  document.execCommand('copy');
  document.body.removeChild(el);
}

export default function SyncSettingsModal({ open, onClose }: SyncSettingsModalProps) {
  const {
    status,
    lastSyncAt,
    lastError,
    isTauri,
    isLoopbackWeb,
    urls,
    activeUrl,
    libraryVersion,
    charts,
    libraryDocs,
    syncNow,
    pairWithPayload,
    updateConnectionConfig,
    triggerLibraryRescan,
  } = useSyncEngine();
  const { theme, toggle: toggleTheme } = useTheme();

  const [platformInfo, setPlatformInfo] = useState<PlatformInfo>({ platform: 'web', cacheDir: null });
  const [pairing, setPairing] = useState<PairingInfoResponse | null>(null);
  const [pairingError, setPairingError] = useState('');
  const [qrSvg, setQrSvg] = useState('');
  const [showHostToken, setShowHostToken] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');
  const [rotating, setRotating] = useState(false);
  const [rescanning, setRescanning] = useState(false);

  // 客户端连接与配对编辑器状态
  const [pairInput, setPairInput] = useState('');
  const [urlInputs, setUrlInputs] = useState<string[]>(['']);
  const [tokenInput, setTokenInput] = useState('');
  const [showClientToken, setShowClientToken] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Tauri 本地附件缓存列表
  const [cachedFiles, setCachedFiles] = useState<CachedFileInfo[]>([]);

  const loadHostPairing = useCallback(async () => {
    setPairingError('');
    try {
      const res = await clientApiFetch('/api/auth/pairing', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(res.status === 403 ? '仅本机回环访问可读取配对中心信息' : `获取配对信息失败 (${res.status})`);
      }
      const data = (await res.json()) as PairingInfoResponse;
      setPairing(data);
      const qrPayload = JSON.stringify({
        v: 1,
        urls: data.urls.map(u => u.url),
        token: data.token,
      });
      const svg = await generatePairingQrSvg(qrPayload);
      setQrSvg(svg);
    } catch (err) {
      setPairingError(err instanceof Error ? err.message : '加载配对信息失败');
    }
  }, []);

  const refreshTauriExtras = useCallback(async () => {
    const info = await getPlatformInfo();
    setPlatformInfo(info);
    if (isTauri) {
      const files = await listCachedFiles();
      setCachedFiles(files);
    }
  }, [isTauri]);

  useEffect(() => {
    if (!open) return;
    const cfg = getClientSyncConfig();
    setUrlInputs(cfg.urls.length > 0 ? cfg.urls : ['']);
    setTokenInput(cfg.token);
    setActionFeedback(null);
    setPairInput('');

    void refreshTauriExtras();
    if (!isTauri && isLoopbackWeb) {
      void loadHostPairing();
    }
  }, [open, isTauri, isLoopbackWeb, loadHostPairing, refreshTauriExtras]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const pairingCode = useMemo(() => {
    if (!pairing) return '';
    return encodePairingCode({
      v: 1,
      urls: pairing.urls.map(u => u.url),
      token: pairing.token,
    });
  }, [pairing]);

  const textDocCount = useMemo(() => libraryDocs.filter(d => d.isText).length, [libraryDocs]);
  const attachmentDocCount = useMemo(() => libraryDocs.filter(d => !d.isText).length, [libraryDocs]);

  if (!open) return null;

  const statusMeta = STATUS_META[status];
  const deviceLabel = isTauri
    ? `Tauri 客户端 (${platformInfo.platform})`
    : isLoopbackWeb
      ? 'Linux 本机服务'
      : '远程浏览器客户端';

  const handleCopy = async (key: string, text: string) => {
    try {
      await copyText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleRotateToken = async () => {
    if (rotating) return;
    setRotating(true);
    setActionFeedback(null);
    try {
      const res = await clientApiFetch('/api/auth/pairing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'rotate' }),
      });
      if (!res.ok) {
        throw new Error(`轮换令牌失败 (${res.status})`);
      }
      await loadHostPairing();
      setActionFeedback({ ok: true, text: '令牌已轮换，已断开的远程客户端需重新配对' });
    } catch (err) {
      setActionFeedback({ ok: false, text: err instanceof Error ? err.message : '轮换令牌失败' });
    } finally {
      setRotating(false);
    }
  };

  const handleRescan = async () => {
    if (rescanning) return;
    setRescanning(true);
    setActionFeedback(null);
    try {
      const res = await triggerLibraryRescan();
      if (res) {
        setActionFeedback({
          ok: true,
          text: `扫描完成（共 ${res.total} 份，新增 ${res.added} / 更新 ${res.updated} / 移除 ${res.deleted}）`,
        });
      }
    } catch (err) {
      setActionFeedback({ ok: false, text: err instanceof Error ? err.message : '扫描失败' });
    } finally {
      setRescanning(false);
    }
  };

  const handlePairCodeApply = async () => {
    if (!pairInput.trim() || actionBusy) return;
    setActionBusy(true);
    setActionFeedback(null);
    const result = await pairWithPayload(pairInput, tokenInput);
    const cfg = getClientSyncConfig();
    setUrlInputs(cfg.urls.length > 0 ? cfg.urls : ['']);
    setTokenInput(cfg.token);
    setActionFeedback({
      ok: result.ok,
      text: result.ok
        ? `配对成功并已全量同步${result.activeUrl ? `（当前节点：${result.activeUrl}）` : ''}`
        : result.error || '配对失败',
    });
    setActionBusy(false);
  };

  const handleProbeAndConnect = async () => {
    if (actionBusy) return;
    setActionBusy(true);
    setActionFeedback(null);
    const cleanUrls = urlInputs.map(u => u.trim()).filter(Boolean);
    const result = await updateConnectionConfig(cleanUrls, tokenInput);
    setActionFeedback({
      ok: result.ok,
      text: result.ok
        ? `连接成功${result.activeUrl ? `（已选用：${result.activeUrl}）` : ''}`
        : result.error || '连接失败',
    });
    setActionBusy(false);
  };

  const handleFullSync = async () => {
    if (actionBusy) return;
    setActionBusy(true);
    setActionFeedback(null);
    const ok = await syncNow({ fullSync: true, fullLibrary: true });
    setActionFeedback({
      ok,
      text: ok ? '已完成双向全量同步与典籍校验' : lastError || '同步未完成，请检查主机连通性',
    });
    setActionBusy(false);
  };

  const moveUrl = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= urlInputs.length) return;
    const copy = [...urlInputs];
    const tmp = copy[idx];
    copy[idx] = copy[target];
    copy[target] = tmp;
    setUrlInputs(copy);
  };

  return (
    <div
      className="sync-modal-backdrop no-print"
      role="dialog"
      aria-modal="true"
      aria-label="同步与配对中心"
      onClick={onClose}
    >
      <div className="sync-modal-dialog" onClick={e => e.stopPropagation()}>
        {/* 弹窗顶栏 */}
        <div className="sync-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span className={`sync-status-dot ${statusMeta.dotClass}`} />
            <div>
              <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '16px', fontWeight: 700, color: 'var(--tx-0)', margin: 0 }}>
                同步与配对中心
              </h2>
              <div style={{ fontSize: '11px', color: 'var(--tx-3)' }}>
                {deviceLabel} · {statusMeta.label}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-ghost"
            style={{ padding: '4px 10px', fontSize: '13px' }}
          >
            关闭
          </button>
        </div>

        <div className="sync-modal-body">
          {/* 运行概览卡片 */}
          <div className="sync-stats-grid">
            <div className="sync-stat-card">
              <div className="sync-stat-label">最近同步</div>
              <div className="sync-stat-value">{formatTimeLabel(lastSyncAt)}</div>
            </div>
            <div className="sync-stat-card">
              <div className="sync-stat-label">命盘卷宗</div>
              <div className="sync-stat-value">{charts.length} 份（已本地保存）</div>
            </div>
            <div className="sync-stat-card">
              <div className="sync-stat-label">典籍资料库 v{libraryVersion}</div>
              <div className="sync-stat-value">{textDocCount} 篇文本 · {attachmentDocCount} 份附件</div>
            </div>
          </div>

          {activeUrl && (
            <div className="sync-info-row">
              <span style={{ color: 'var(--tx-3)' }}>当前连接主机：</span>
              <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--tx-0)' }}>{activeUrl}</span>
            </div>
          )}

          {lastError && status !== 'online' && (
            <div className="sync-alert sync-alert-warn">
              {lastError}
            </div>
          )}

          {actionFeedback && (
            <div className={`sync-alert ${actionFeedback.ok ? 'sync-alert-ok' : 'sync-alert-warn'}`}>
              {actionFeedback.text}
            </div>
          )}

          {/* 界面主题偏好（跨端实时同步） */}
          <div className="sync-section-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
              <div>
                <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--tx-0)' }}>宣纸 · 水墨界面风格</div>
                <div style={{ fontSize: '11.5px', color: 'var(--tx-3)' }}>切换后自动写入同步偏好并在多端保持一致</div>
              </div>
              <button type="button" onClick={toggleTheme} className="btn-ghost">
                当前：{theme === 'light' ? '宣纸浅色' : '水墨夜色'}（切换）
              </button>
            </div>
          </div>

          {/* 本机回环服务配对中心 */}
          {!isTauri && isLoopbackWeb && (
            <div className="sync-section-card">
              <div className="sync-section-title">
                <span>本机配对中心（供 Windows / Android 客户端接入）</span>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button type="button" onClick={handleRescan} disabled={rescanning} className="btn-ghost" style={{ padding: '4px 9px' }}>
                    {rescanning ? '扫描中…' : '重新扫描资料库'}
                  </button>
                  <button type="button" onClick={handleRotateToken} disabled={rotating} className="btn-ghost" style={{ padding: '4px 9px', color: 'var(--ji)' }}>
                    {rotating ? '轮换中…' : '轮换令牌'}
                  </button>
                </div>
              </div>

              {pairingError ? (
                <div style={{ fontSize: '12px', color: 'var(--ji)' }}>{pairingError}</div>
              ) : pairing ? (
                <div className="sync-pairing-layout">
                  {qrSvg && (
                    <div className="sync-qr-box">
                      <img
                        src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg)}`}
                        alt="紫微排盘配对二维码"
                        width={148}
                        height={148}
                        style={{ display: 'block' }}
                      />
                      <div style={{ fontSize: '10.5px', color: '#59554C', marginTop: '4px' }}>离线本地生成二维码</div>
                    </div>
                  )}

                  <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div>
                      <div style={{ fontSize: '11px', color: 'var(--tx-3)', marginBottom: '4px' }}>一键配对码（推荐复制粘贴到手机/电脑客户端）</div>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <input
                          type="text"
                          readOnly
                          value={pairingCode}
                          className="input-base"
                          style={{ padding: '6px 9px', fontSize: '11.5px', fontFamily: 'var(--font-mono)' }}
                          onFocus={e => e.currentTarget.select()}
                        />
                        <button
                          type="button"
                          className="btn-primary"
                          style={{ padding: '6px 12px', fontSize: '12px', flexShrink: 0 }}
                          onClick={() => handleCopy('code', pairingCode)}
                        >
                          {copiedKey === 'code' ? '已复制 ✓' : '复制'}
                        </button>
                      </div>
                    </div>

                    <div>
                      <div style={{ fontSize: '11px', color: 'var(--tx-3)', marginBottom: '4px' }}>主机监听地址</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        {pairing.urls.map(item => (
                          <div key={item.url} className="sync-url-pill">
                            <span className="sync-url-kind">{item.label}</span>
                            <code style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', fontSize: '11.5px' }}>
                              {item.url}
                            </code>
                            <button
                              type="button"
                              className="btn-ghost"
                              style={{ padding: '2px 8px', fontSize: '11px' }}
                              onClick={() => handleCopy(item.url, item.url)}
                            >
                              {copiedKey === item.url ? '已复制' : '复制'}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div style={{ fontSize: '11px', color: 'var(--tx-3)', marginBottom: '4px' }}>访问令牌（Token）</div>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <input
                          type={showHostToken ? 'text' : 'password'}
                          readOnly
                          value={pairing.token}
                          className="input-base"
                          style={{ padding: '6px 9px', fontSize: '11.5px', fontFamily: 'var(--font-mono)' }}
                        />
                        <button
                          type="button"
                          className="btn-ghost"
                          style={{ padding: '5px 9px', flexShrink: 0 }}
                          onClick={() => setShowHostToken(v => !v)}
                        >
                          {showHostToken ? '隐藏' : '显示'}
                        </button>
                        <button
                          type="button"
                          className="btn-ghost"
                          style={{ padding: '5px 9px', flexShrink: 0 }}
                          onClick={() => handleCopy('token', pairing.token)}
                        >
                          {copiedKey === 'token' ? '已复制' : '复制'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div style={{ fontSize: '12px', color: 'var(--tx-3)' }}>正在生成配对信息…</div>
              )}

              <div style={{ marginTop: '12px', display: 'flex', justifyContent: 'flex-end' }}>
                <button type="button" onClick={handleFullSync} disabled={actionBusy} className="btn-primary">
                  {actionBusy ? '同步中…' : '立即全量同步'}
                </button>
              </div>
            </div>
          )}

          {/* 远程客户端配对与地址列表编辑 */}
          {(isTauri || !isLoopbackWeb) && (
            <div className="sync-section-card">
              <div className="sync-section-title">
                <span>连接 Linux 主机</span>
                <span style={{ fontSize: '11px', color: 'var(--tx-3)', fontWeight: 400 }}>
                  支持 Tailscale 与局域网多地址自动切换
                </span>
              </div>

              <div style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '11.5px', color: 'var(--tx-2)', marginBottom: '4px' }}>
                  快捷导入配对码（粘贴主机生成的 ziwei-pair:... 或 JSON）
                </label>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <input
                    type="text"
                    value={pairInput}
                    onChange={e => setPairInput(e.target.value)}
                    placeholder="ziwei-pair:..."
                    className="input-base"
                    style={{ padding: '7px 10px', fontSize: '12px', fontFamily: 'var(--font-mono)' }}
                  />
                  <button
                    type="button"
                    onClick={handlePairCodeApply}
                    disabled={actionBusy || !pairInput.trim()}
                    className="btn-primary"
                    style={{ flexShrink: 0, padding: '7px 13px', fontSize: '12px' }}
                  >
                    解析并连接
                  </button>
                </div>
              </div>

              <div style={{ marginBottom: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                  <label style={{ fontSize: '11.5px', color: 'var(--tx-2)' }}>
                    候选主机地址（按优先级从上到下测速）
                  </label>
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ padding: '2px 8px', fontSize: '11px' }}
                    onClick={() => setUrlInputs(prev => [...prev, ''])}
                  >
                    + 添加地址
                  </button>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {urlInputs.map((val, idx) => (
                    <div key={idx} style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                      <input
                        type="url"
                        value={val}
                        onChange={e => {
                          const next = [...urlInputs];
                          next[idx] = e.target.value;
                          setUrlInputs(next);
                        }}
                        placeholder={idx === 0 ? '例如 http://100.x.x.x:3002 (Tailscale)' : '例如 http://192.168.1.x:3002 (局域网)'}
                        className="input-base"
                        style={{ padding: '6px 9px', fontSize: '12px', fontFamily: 'var(--font-mono)' }}
                      />
                      <button
                        type="button"
                        className="btn-ghost"
                        style={{ padding: '4px 7px' }}
                        disabled={idx === 0}
                        onClick={() => moveUrl(idx, -1)}
                        title="上移优先级"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="btn-ghost"
                        style={{ padding: '4px 7px' }}
                        disabled={idx === urlInputs.length - 1}
                        onClick={() => moveUrl(idx, 1)}
                        title="下移优先级"
                      >
                        ↓
                      </button>
                      {urlInputs.length > 1 && (
                        <button
                          type="button"
                          className="btn-ghost"
                          style={{ padding: '4px 7px', color: 'var(--ji)' }}
                          onClick={() => setUrlInputs(prev => prev.filter((_, i) => i !== idx))}
                          title="移除"
                        >
                          ×
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '11.5px', color: 'var(--tx-2)', marginBottom: '4px' }}>
                  配对令牌（Token）
                </label>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <input
                    type={showClientToken ? 'text' : 'password'}
                    value={tokenInput}
                    onChange={e => setTokenInput(e.target.value)}
                    placeholder="粘贴主机生成的 64 位同步令牌"
                    className="input-base"
                    style={{ padding: '6px 9px', fontSize: '12px', fontFamily: 'var(--font-mono)' }}
                  />
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ flexShrink: 0 }}
                    onClick={() => setShowClientToken(v => !v)}
                  >
                    {showClientToken ? '隐藏' : '显示'}
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'flex-end' }}>
                <button type="button" onClick={handleProbeAndConnect} disabled={actionBusy} className="btn-ghost">
                  {actionBusy ? '探测中…' : '测速并连接'}
                </button>
                <button type="button" onClick={handleFullSync} disabled={actionBusy || (isTauri && urls.length === 0)} className="btn-primary">
                  {actionBusy ? '同步中…' : '立即全量同步'}
                </button>
              </div>
            </div>
          )}

          {/* Tauri 本地离线缓存附件管理 */}
          {isTauri && (
            <div className="sync-section-card">
              <div className="sync-section-title">
                <span>离线缓存附件（原生磁盘）</span>
                <span style={{ fontSize: '11px', color: 'var(--tx-3)', fontWeight: 400 }}>
                  {cachedFiles.length} 份
                </span>
              </div>
              {platformInfo.cacheDir && (
                <div style={{ fontSize: '11px', color: 'var(--tx-3)', fontFamily: 'var(--font-mono)', marginBottom: '8px', wordBreak: 'break-all' }}>
                  目录：{platformInfo.cacheDir}
                </div>
              )}
              {cachedFiles.length === 0 ? (
                <div style={{ fontSize: '12px', color: 'var(--tx-3)' }}>
                  暂无已缓存的 PDF / DOC 附件，可在「典籍资料库 → 原始附件」中按需下载离线缓存。
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {cachedFiles.map(file => (
                    <div key={file.localPath} className="sync-url-pill">
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '12px', color: 'var(--tx-0)', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {file.fileName}
                        </div>
                        <div style={{ fontSize: '10.5px', color: 'var(--tx-3)', fontFamily: 'var(--font-mono)' }}>
                          {formatBytes(file.sizeBytes)}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn-ghost"
                        style={{ padding: '3px 8px', fontSize: '11px' }}
                        onClick={() => void openCachedFile(file.localPath)}
                      >
                        打开
                      </button>
                      <button
                        type="button"
                        className="btn-ghost"
                        style={{ padding: '3px 8px', fontSize: '11px', color: 'var(--ji)' }}
                        onClick={async () => {
                          await removeCachedFile(file.localPath);
                          await refreshTauriExtras();
                        }}
                      >
                        删除
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
