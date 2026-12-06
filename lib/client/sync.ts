'use client';

import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { BirthFormState } from '@/components/BirthForm';
import type {
  ChartRecord,
  ChatMessageStored,
  ChatThreadRecord,
  LibraryBundleResponse,
  LibraryDocFull,
  LibraryManifestResponse,
  LibraryScanResponse,
  SyncPullResponse,
  VerifyAuthResponse,
} from '@/lib/sync/types';
import type { SancaiInput } from '@/lib/ziwei/sancai';
import {
  buildAuthorizedEventsUrl,
  clientApiFetch,
  getClientSyncConfig,
  isLocalLoopbackOrigin,
  isTauriRuntime,
  parsePairingPayload,
  probeBestServerUrl,
  resolveActiveBaseUrl,
  saveClientSyncConfig,
} from '@/lib/client/api';
import {
  applySyncPullToLocal,
  buildPushPayloadFromOutbox,
  clearChatThreadRecord,
  getChatThreadRecord,
  getLocalMeta,
  getPreferenceRecord,
  getSancaiRecord,
  listCharts,
  listLocalLibraryDocs,
  listOutbox,
  mergeLibraryBundle,
  migrateLegacyLocalStorageIfNeeded,
  removePushedOutboxItems,
  saveChartRecord,
  saveChatThreadRecord,
  savePreferenceRecord,
  saveSancaiRecord,
  setLocalMeta,
  softDeleteChart,
} from '@/lib/client/storage';

export type SyncStatus = 'online' | 'syncing' | 'offline' | 'unpaired' | 'error';

export interface SyncEngineContextValue {
  ready: boolean;
  initialSyncDone: boolean;
  status: SyncStatus;
  lastSyncAt: number | null;
  lastError: string | null;
  isTauri: boolean;
  isLoopbackWeb: boolean;
  urls: string[];
  activeUrl: string;
  hasToken: boolean;
  libraryVersion: number;
  charts: ChartRecord[];
  libraryDocs: LibraryDocFull[];
  dataRevision: number;
  syncNow: (opts?: { fullLibrary?: boolean; fullSync?: boolean }) => Promise<boolean>;
  pairWithPayload: (
    payloadStrOrUrl: string,
    token?: string,
  ) => Promise<{ ok: boolean; activeUrl?: string; error?: string }>;
  updateConnectionConfig: (
    urls: string[],
    token: string,
  ) => Promise<{ ok: boolean; activeUrl?: string; error?: string }>;
  saveChart: (form: BirthFormState) => Promise<ChartRecord>;
  deleteChart: (chartKeyOrId: string) => Promise<void>;
  getSancai: (chartKey: string) => Promise<SancaiInput>;
  saveSancai: (chartKey: string, data: SancaiInput) => Promise<void>;
  getChatThread: (chartKey: string) => Promise<ChatThreadRecord | null>;
  saveChatThread: (chartKey: string, messages: ChatMessageStored[]) => Promise<ChatThreadRecord>;
  clearChatThread: (chartKey: string) => Promise<void>;
  savePreference: (key: string, value: unknown) => Promise<void>;
  triggerLibraryRescan: () => Promise<LibraryScanResponse | null>;
}

const SyncContext = createContext<SyncEngineContextValue | null>(null);

function emitRemoteThemeChange(theme: 'light' | 'dark'): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('ziwei-preference-remote-change', {
      detail: { key: 'theme', value: theme },
    }),
  );
}

export function SyncProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [initialSyncDone, setInitialSyncDone] = useState(false);
  const [status, setStatus] = useState<SyncStatus>('offline');
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [isTauri, setIsTauri] = useState(false);
  const [isLoopbackWeb, setIsLoopbackWeb] = useState(false);
  const [urls, setUrls] = useState<string[]>([]);
  const [activeUrl, setActiveUrl] = useState('');
  const [hasToken, setHasToken] = useState(false);
  const [libraryVersion, setLibraryVersion] = useState(0);
  const [charts, setCharts] = useState<ChartRecord[]>([]);
  const [libraryDocs, setLibraryDocs] = useState<LibraryDocFull[]>([]);
  const [dataRevision, setDataRevision] = useState(0);

  const syncInFlightRef = useRef(false);
  const queuedSyncOptsRef = useRef<{ fullLibrary?: boolean; fullSync?: boolean } | null>(null);
  const pushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sseRef = useRef<EventSource | null>(null);
  const sseRetryRef = useRef(0);
  const sseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const refreshConfigSnapshot = useCallback(() => {
    const cfg = getClientSyncConfig();
    setUrls(cfg.urls);
    setActiveUrl(resolveActiveBaseUrl(cfg));
    setHasToken(Boolean(cfg.token));
    return cfg;
  }, []);

  const reloadLocalLists = useCallback(async () => {
    const [nextCharts, nextDocs] = await Promise.all([
      listCharts(),
      listLocalLibraryDocs(),
    ]);
    if (!mountedRef.current) return;
    setCharts(nextCharts);
    setLibraryDocs(nextDocs);
  }, []);

  const syncNow = useCallback(
    async (opts?: { fullLibrary?: boolean; fullSync?: boolean }): Promise<boolean> => {
      if (syncInFlightRef.current) {
        queuedSyncOptsRef.current = {
          fullLibrary: Boolean(queuedSyncOptsRef.current?.fullLibrary || opts?.fullLibrary),
          fullSync: Boolean(queuedSyncOptsRef.current?.fullSync || opts?.fullSync),
        };
        return false;
      }

      const cfg = refreshConfigSnapshot();
      const tauri = isTauriRuntime();
      const loopback = isLocalLoopbackOrigin();

      if (tauri && cfg.urls.length === 0) {
        setStatus('unpaired');
        setLastError('请先扫码或粘贴配对码连接 Linux 主机');
        return false;
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setStatus('offline');
        return false;
      }

      syncInFlightRef.current = true;
      setStatus('syncing');
      setLastError(null);

      try {
        // 在 Tauri 或多地址模式下若尚无 activeUrl，先并发测速挑选最优节点
        if ((tauri || cfg.urls.length > 1) && cfg.urls.length > 0 && !cfg.activeUrl) {
          const probed = await probeBestServerUrl(cfg.urls);
          if (probed) {
            saveClientSyncConfig({ ...cfg, activeUrl: probed });
            refreshConfigSnapshot();
          }
        }

        // 1. 推送本地 outbox 增量修改
        const outboxItems = await listOutbox();
        if (outboxItems.length > 0) {
          const payload = await buildPushPayloadFromOutbox(outboxItems);
          const pushRes = await clientApiFetch('/api/sync/push', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          if (pushRes.status === 401 || pushRes.status === 403) {
            if (mountedRef.current) {
              setStatus('unpaired');
              setLastError(loopback ? '回环鉴权异常' : '同步令牌未配置或已失效，请重新配对');
            }
            return false;
          }
          if (!pushRes.ok) {
            throw new Error(`同步推送失败 (${pushRes.status})`);
          }
          await removePushedOutboxItems(outboxItems);
        }

        // 2. 拉取服务端增量变更
        const since = opts?.fullSync ? 0 : ((await getLocalMeta<number>('lastSyncAt')) ?? 0);
        const pullRes = await clientApiFetch(`/api/sync/pull?since=${encodeURIComponent(String(since))}`, {
          method: 'GET',
          cache: 'no-store',
        });
        if (pullRes.status === 401 || pullRes.status === 403) {
          if (mountedRef.current) {
            setStatus('unpaired');
            setLastError('同步令牌未配置或已失效，请重新配对');
          }
          return false;
        }
        if (!pullRes.ok) {
          throw new Error(`同步拉取失败 (${pullRes.status})`);
        }

        const pullData = (await pullRes.json()) as SyncPullResponse;
        const mergeResult = await applySyncPullToLocal(pullData);
        if (mergeResult.themeUpdated) {
          emitRemoteThemeChange(mergeResult.themeUpdated);
        }

        await setLocalMeta('lastSyncAt', pullData.serverTime);

        // 3. 检查典籍资料库版本并按需拉取离线同步包 + 清单
        const localLibVersion = (await getLocalMeta<number>('libraryVersion')) ?? 0;
        const existingDocs = await listLocalLibraryDocs();
        const needsLibrarySync =
          Boolean(opts?.fullLibrary) ||
          pullData.libraryVersion > localLibVersion ||
          (pullData.libraryVersion > 0 && existingDocs.length === 0);

        if (needsLibrarySync) {
          const libSince =
            opts?.fullLibrary || existingDocs.length === 0
              ? 0
              : ((await getLocalMeta<number>('lastLibrarySyncAt')) ?? 0);

          const [bundleResult, manifestResult] = await Promise.allSettled([
            clientApiFetch(`/api/library/bundle?since=${encodeURIComponent(String(libSince))}`, {
              cache: 'no-store',
            }),
            clientApiFetch('/api/library/manifest', { cache: 'no-store' }),
          ]);

          let bundleData: LibraryBundleResponse | null = null;
          let manifestData: LibraryManifestResponse | null = null;

          if (bundleResult.status === 'fulfilled' && bundleResult.value.ok) {
            bundleData = (await bundleResult.value.json()) as LibraryBundleResponse;
          }
          if (manifestResult.status === 'fulfilled' && manifestResult.value.ok) {
            manifestData = (await manifestResult.value.json()) as LibraryManifestResponse;
          }

          if (bundleData || manifestData) {
            const nextDocs = await mergeLibraryBundle(
              bundleData?.docs ?? [],
              bundleData?.deletedIds ?? [],
              manifestData?.docs,
            );
            const nextVersion =
              bundleData?.libraryVersion ?? manifestData?.libraryVersion ?? pullData.libraryVersion;
            await setLocalMeta('libraryVersion', nextVersion);
            if (bundleData?.serverTime) {
              await setLocalMeta('lastLibrarySyncAt', bundleData.serverTime);
            }
            if (mountedRef.current) {
              setLibraryVersion(nextVersion);
              setLibraryDocs(nextDocs);
            }
          }
        } else if (mountedRef.current) {
          setLibraryVersion(pullData.libraryVersion || localLibVersion);
        }

        await reloadLocalLists();
        refreshConfigSnapshot();

        if (mountedRef.current) {
          setLastSyncAt(pullData.serverTime);
          setStatus('online');
          setLastError(null);
          if (mergeResult.changed || needsLibrarySync) {
            setDataRevision(r => r + 1);
          }
        }
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '连接同步服务失败';
        const isNetworkFailure =
          err instanceof TypeError ||
          msg.includes('Failed to fetch') ||
          msg.includes('NetworkError') ||
          msg.includes('Load failed') ||
          msg.includes('尚未配置主机地址');
        if (mountedRef.current) {
          if (tauri && cfg.urls.length === 0) {
            setStatus('unpaired');
          } else {
            setStatus(isNetworkFailure ? 'offline' : 'error');
          }
          setLastError(msg);
        }
        return false;
      } finally {
        syncInFlightRef.current = false;
        const queued = queuedSyncOptsRef.current;
        queuedSyncOptsRef.current = null;
        if (queued && mountedRef.current) {
          void syncNow(queued);
        }
      }
    },
    [refreshConfigSnapshot, reloadLocalLists],
  );

  const schedulePushSync = useCallback(
    (delayMs = 300) => {
      if (pushTimerRef.current) clearTimeout(pushTimerRef.current);
      pushTimerRef.current = setTimeout(() => {
        pushTimerRef.current = null;
        void syncNow();
      }, delayMs);
    },
    [syncNow],
  );

  // 初始化 SSE 长连接与重连退避
  const connectSse = useCallback(() => {
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;
    if (sseTimerRef.current) {
      clearTimeout(sseTimerRef.current);
      sseTimerRef.current = null;
    }
    if (sseRef.current) {
      sseRef.current.close();
      sseRef.current = null;
    }

    const cfg = getClientSyncConfig();
    const tauri = isTauriRuntime();
    const loopback = isLocalLoopbackOrigin();

    if (tauri && (!cfg.urls.length || !cfg.token)) return;
    if (!loopback && !cfg.token) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    try {
      const es = new EventSource(buildAuthorizedEventsUrl());
      sseRef.current = es;

      const handleUpdateEvent = () => {
        schedulePushSync(220);
      };

      es.addEventListener('connected', () => {
        sseRetryRef.current = 0;
      });
      es.addEventListener('sync-updated', handleUpdateEvent);
      es.addEventListener('library-updated', () => {
        if (sseTimerRef.current) clearTimeout(sseTimerRef.current);
        void syncNow({ fullLibrary: false });
      });
      es.onmessage = handleUpdateEvent;

      es.onerror = () => {
        es.close();
        if (sseRef.current === es) {
          sseRef.current = null;
        }
        if (!mountedRef.current) return;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          setStatus('offline');
          return;
        }
        const delay = Math.min(30000, 2000 * 2 ** sseRetryRef.current);
        sseRetryRef.current = Math.min(sseRetryRef.current + 1, 5);
        sseTimerRef.current = setTimeout(() => {
          connectSse();
        }, delay);
      };
    } catch {
      // ignore EventSource init failure in restricted environments
    }
  }, [schedulePushSync, syncNow]);

  // 挂载时立即离线加载 IndexedDB + 迁移旧数据，并触发首次同步
  useEffect(() => {
    mountedRef.current = true;
    setIsTauri(isTauriRuntime());
    setIsLoopbackWeb(isLocalLoopbackOrigin());
    refreshConfigSnapshot();

    let cancelled = false;
    (async () => {
      await migrateLegacyLocalStorageIfNeeded();
      const [initialCharts, initialDocs, savedLastSync, savedLibVer, themePref] = await Promise.all([
        listCharts(),
        listLocalLibraryDocs(),
        getLocalMeta<number>('lastSyncAt'),
        getLocalMeta<number>('libraryVersion'),
        getPreferenceRecord('theme'),
      ]);

      if (cancelled || !mountedRef.current) return;

      setCharts(initialCharts);
      setLibraryDocs(initialDocs);
      setLastSyncAt(savedLastSync ?? null);
      setLibraryVersion(savedLibVer ?? 0);
      if (themePref && (themePref.value === 'light' || themePref.value === 'dark')) {
        emitRemoteThemeChange(themePref.value);
      }
      setReady(true);

      const ok = await syncNow();
      if (!cancelled && mountedRef.current) {
        setInitialSyncDone(true);
        if (ok) {
          connectSse();
        }
      }
    })();

    return () => {
      cancelled = true;
      mountedRef.current = false;
      if (pushTimerRef.current) clearTimeout(pushTimerRef.current);
      if (sseTimerRef.current) clearTimeout(sseTimerRef.current);
      if (sseRef.current) {
        sseRef.current.close();
        sseRef.current = null;
      }
    };
  }, [connectSse, refreshConfigSnapshot, syncNow]);

  // 网络恢复、页面重新聚焦与本地主题变更监听
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleOnline = async () => {
      const cfg = getClientSyncConfig();
      if (cfg.urls.length > 0) {
        const best = await probeBestServerUrl(cfg.urls);
        if (best) {
          saveClientSyncConfig({ ...cfg, activeUrl: best });
          refreshConfigSnapshot();
        }
      }
      const ok = await syncNow();
      if (ok) connectSse();
    };

    const handleOffline = () => {
      if (mountedRef.current) {
        setStatus('offline');
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void syncNow();
      }
    };

    const handleLocalPreference = () => {
      schedulePushSync(200);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('ziwei-preference-local-change', handleLocalPreference);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('ziwei-preference-local-change', handleLocalPreference);
    };
  }, [connectSse, refreshConfigSnapshot, schedulePushSync, syncNow]);

  const updateConnectionConfig = useCallback(
    async (
      nextUrls: string[],
      nextToken: string,
    ): Promise<{ ok: boolean; activeUrl?: string; error?: string }> => {
      const cleaned = saveClientSyncConfig({
        urls: nextUrls,
        token: nextToken,
      });
      refreshConfigSnapshot();

      const tauri = isTauriRuntime();
      if (tauri && cleaned.urls.length === 0) {
        setStatus('unpaired');
        return { ok: false, error: '请至少填写一个 Linux 主机地址（如 Tailscale 或局域网地址）' };
      }

      const best = await probeBestServerUrl(cleaned.urls);
      if (best === null) {
        setStatus('offline');
        const errMsg = '无法连接候选主机地址，请确认 Linux 服务已启动且 Tailscale/局域网互通';
        setLastError(errMsg);
        return { ok: false, error: errMsg };
      }

      const updated = saveClientSyncConfig({
        ...cleaned,
        ...(best ? { activeUrl: best } : {}),
      });
      refreshConfigSnapshot();

      try {
        const verifyRes = await clientApiFetch('/api/auth/verify', { cache: 'no-store' });
        if (verifyRes.status === 401 || verifyRes.status === 403) {
          setStatus('unpaired');
          const errMsg = '配对令牌校验失败，请核对主机配对中心显示的令牌';
          setLastError(errMsg);
          return { ok: false, error: errMsg };
        }
        if (!verifyRes.ok) {
          const errMsg = `服务端验通失败 (${verifyRes.status})`;
          setStatus('error');
          setLastError(errMsg);
          return { ok: false, error: errMsg };
        }
        const verified = (await verifyRes.json()) as VerifyAuthResponse;
        if (!verified?.ok) {
          return { ok: false, error: '服务端响应格式异常' };
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : '连接验证异常';
        setStatus('offline');
        setLastError(errMsg);
        return { ok: false, error: errMsg };
      }

      const synced = await syncNow({ fullSync: true, fullLibrary: true });
      if (synced) {
        connectSse();
      }
      return {
        ok: synced,
        activeUrl: updated.activeUrl ?? best,
        ...(synced ? {} : { error: '已验通连接，但首次同步未完成' }),
      };
    },
    [connectSse, refreshConfigSnapshot, syncNow],
  );

  const pairWithPayload = useCallback(
    async (
      payloadStrOrUrl: string,
      manualToken?: string,
    ): Promise<{ ok: boolean; activeUrl?: string; error?: string }> => {
      const current = getClientSyncConfig();
      const parsed = parsePairingPayload(payloadStrOrUrl, manualToken ?? current.token);
      if (!parsed) {
        return { ok: false, error: '配对码或主机地址格式无效' };
      }
      const finalUrls = parsed.urls.length > 0 ? parsed.urls : current.urls;
      const finalToken = parsed.token || manualToken?.trim() || current.token;
      return await updateConnectionConfig(finalUrls, finalToken);
    },
    [updateConnectionConfig],
  );

  const saveChart = useCallback(
    async (form: BirthFormState): Promise<ChartRecord> => {
      const record = await saveChartRecord(form);
      await reloadLocalLists();
      schedulePushSync(200);
      return record;
    },
    [reloadLocalLists, schedulePushSync],
  );

  const deleteChart = useCallback(
    async (chartKeyOrId: string): Promise<void> => {
      await softDeleteChart(chartKeyOrId);
      await reloadLocalLists();
      schedulePushSync(200);
    },
    [reloadLocalLists, schedulePushSync],
  );

  const getSancai = useCallback(async (chartKey: string): Promise<SancaiInput> => {
    const rec = await getSancaiRecord(chartKey);
    return rec?.data ?? {};
  }, []);

  const saveSancai = useCallback(
    async (chartKey: string, data: SancaiInput): Promise<void> => {
      if (!chartKey || chartKey === 'empty') return;
      await saveSancaiRecord(chartKey, data);
      schedulePushSync(450);
    },
    [schedulePushSync],
  );

  const getChatThread = useCallback(async (chartKey: string): Promise<ChatThreadRecord | null> => {
    return await getChatThreadRecord(chartKey);
  }, []);

  const saveChatThread = useCallback(
    async (chartKey: string, messages: ChatMessageStored[]): Promise<ChatThreadRecord> => {
      const record = await saveChatThreadRecord(chartKey, messages);
      schedulePushSync(250);
      return record;
    },
    [schedulePushSync],
  );

  const clearChatThread = useCallback(
    async (chartKey: string): Promise<void> => {
      await clearChatThreadRecord(chartKey);
      schedulePushSync(200);
    },
    [schedulePushSync],
  );

  const savePreference = useCallback(
    async (key: string, value: unknown): Promise<void> => {
      await savePreferenceRecord(key, value);
      schedulePushSync(200);
    },
    [schedulePushSync],
  );

  const triggerLibraryRescan = useCallback(async (): Promise<LibraryScanResponse | null> => {
    const res = await clientApiFetch('/api/library/scan', { method: 'POST' });
    if (!res.ok) {
      throw new Error(`重新扫描失败 (${res.status})`);
    }
    const scanResult = (await res.json()) as LibraryScanResponse;
    await syncNow({ fullLibrary: scanResult.added + scanResult.updated + scanResult.deleted > 0 });
    return scanResult;
  }, [syncNow]);

  const value = useMemo<SyncEngineContextValue>(
    () => ({
      ready,
      initialSyncDone,
      status,
      lastSyncAt,
      lastError,
      isTauri,
      isLoopbackWeb,
      urls,
      activeUrl,
      hasToken,
      libraryVersion,
      charts,
      libraryDocs,
      dataRevision,
      syncNow,
      pairWithPayload,
      updateConnectionConfig,
      saveChart,
      deleteChart,
      getSancai,
      saveSancai,
      getChatThread,
      saveChatThread,
      clearChatThread,
      savePreference,
      triggerLibraryRescan,
    }),
    [
      ready,
      initialSyncDone,
      status,
      lastSyncAt,
      lastError,
      isTauri,
      isLoopbackWeb,
      urls,
      activeUrl,
      hasToken,
      libraryVersion,
      charts,
      libraryDocs,
      dataRevision,
      syncNow,
      pairWithPayload,
      updateConnectionConfig,
      saveChart,
      deleteChart,
      getSancai,
      saveSancai,
      getChatThread,
      saveChatThread,
      clearChatThread,
      savePreference,
      triggerLibraryRescan,
    ],
  );

  return createElement(SyncContext.Provider, { value }, children);
}

export function useSyncEngine(): SyncEngineContextValue {
  const ctx = useContext(SyncContext);
  if (!ctx) {
    throw new Error('useSyncEngine must be used inside SyncProvider');
  }
  return ctx;
}

export function useSyncEngineOptional(): SyncEngineContextValue | null {
  return useContext(SyncContext);
}
