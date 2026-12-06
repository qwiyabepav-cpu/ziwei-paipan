export type SyncEventType = 'sync-updated' | 'library-updated';

export type SyncEventListener = (event: SyncEventType, data: Record<string, unknown>) => void;

const GLOBAL_LISTENERS_KEY = '__ziweiSyncEventListeners';

function getListenerSet(): Set<SyncEventListener> {
  const g = globalThis as Record<string, unknown>;
  let listeners = g[GLOBAL_LISTENERS_KEY] as Set<SyncEventListener> | undefined;
  if (!listeners) {
    listeners = new Set<SyncEventListener>();
    g[GLOBAL_LISTENERS_KEY] = listeners;
  }
  return listeners;
}

/** 订阅服务端同步与资料库更新事件，返回取消订阅函数 */
export function subscribeSyncEvents(listener: SyncEventListener): () => void {
  const listeners = getListenerSet();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 向所有当前活跃的 SSE 客户端广播事件 */
export function emitSyncEvent(event: SyncEventType, data: Record<string, unknown> = {}): void {
  const listeners = getListenerSet();
  for (const listener of [...listeners]) {
    try {
      listener(event, data);
    } catch {
      // 单个客户端监听异常不影响其他订阅者
    }
  }
}
