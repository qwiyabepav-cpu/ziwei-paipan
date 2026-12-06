'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { LibraryDocFull } from '@/lib/sync/types';
import {
  buildAuthorizedFileUrl,
  cacheLibraryFile,
  clientApiFetch,
  isTauriRuntime,
  listCachedFiles,
  openCachedFile,
  removeCachedFile,
  type CachedFileInfo,
} from '@/lib/client/api';
import { searchLibraryDocs } from '@/lib/client/storage';
import { useSyncEngine } from '@/lib/client/sync';
import TaijiIcon from '@/components/ui/TaijiIcon';

const CATEGORIES = ['全部', '教材与笔记', '视频精读', '校勘与规范', '旧资料库', '新增资料'] as const;
type TypeFilter = 'all' | 'text' | 'attachments';
type ReaderFontSize = 'sm' | 'md' | 'lg';

const WEB_CACHE_NAME = 'ziwei-library-attachments-v1';

function webCacheKey(docId: string): string {
  return `/__ziwei_offline_file__/${encodeURIComponent(docId)}`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateTime(ts: number): string {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function getFileNameFromRelPath(relPath: string, title: string, ext: string): string {
  const parts = relPath.split(/[\\/]/).filter(Boolean);
  const last = parts[parts.length - 1];
  if (last) return last;
  return ext ? `${title}${ext.startsWith('.') ? ext : `.${ext}`}` : title;
}

function isImageExt(ext: string): boolean {
  return ['.png', '.jpg', '.jpeg', '.webp', '.svg', '.gif'].includes(ext.toLowerCase());
}

function highlightText(text: string, terms: string[], keyPrefix: string): ReactNode {
  if (!terms.length || !text) return text;
  const escaped = terms
    .filter(Boolean)
    .map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!escaped.length) return text;

  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(regex);
  return parts.map((part, idx) => {
    const isHit = terms.some(t => t.toLowerCase() === part.toLowerCase());
    if (isHit) {
      return (
        <mark key={`${keyPrefix}-m-${idx}`} className="library-highlight">
          {part}
        </mark>
      );
    }
    return <span key={`${keyPrefix}-t-${idx}`}>{part}</span>;
  });
}

function isSafeLinkUrl(url: string): boolean {
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed) || trimmed.startsWith('#');
}

function renderInlineMarkdown(text: string, terms: string[], keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // 匹配行内代码、粗体、斜体、链接
  const tokenRe = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(highlightText(text.slice(lastIndex, match.index), terms, `${keyPrefix}-p-${idx++}`));
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code key={`${keyPrefix}-c-${idx++}`} className="library-inline-code">
          {highlightText(token.slice(1, -1), terms, `${keyPrefix}-ci-${idx}`)}
        </code>,
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${idx++}`}>
          {highlightText(token.slice(2, -2), terms, `${keyPrefix}-bi-${idx}`)}
        </strong>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={`${keyPrefix}-i-${idx++}`}>
          {highlightText(token.slice(1, -1), terms, `${keyPrefix}-ii-${idx}`)}
        </em>,
      );
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch && isSafeLinkUrl(linkMatch[2])) {
        nodes.push(
          <a
            key={`${keyPrefix}-a-${idx++}`}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="library-link"
          >
            {highlightText(linkMatch[1], terms, `${keyPrefix}-ai-${idx}`)}
          </a>,
        );
      } else {
        nodes.push(highlightText(token, terms, `${keyPrefix}-lt-${idx++}`));
      }
    }
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(highlightText(text.slice(lastIndex), terms, `${keyPrefix}-end`));
  }
  return nodes;
}

/** 安全无 XSS 的 React Markdown 渲染器（不使用 dangerouslySetInnerHTML）。 */
function SafeMarkdownView({
  content,
  highlightTerms,
  fontSize,
}: {
  content: string;
  highlightTerms: string[];
  fontSize: ReaderFontSize;
}) {
  const blocks = useMemo(() => {
    const lines = content.replace(/\r\n/g, '\n').split('\n');
    const out: ReactNode[] = [];
    let i = 0;
    let blockKey = 0;

    const isTableSeparator = (line: string) =>
      /^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(line);

    const parseTableRow = (line: string) =>
      line
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map(c => c.trim());

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      // 围栏代码块
      if (trimmed.startsWith('```')) {
        const lang = trimmed.slice(3).trim();
        const codeLines: string[] = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(lines[i]);
          i++;
        }
        i++; // 跳过结束 ```
        out.push(
          <pre key={`b-${blockKey++}`} className="library-code-block" data-lang={lang || undefined}>
            <code>{codeLines.join('\n')}</code>
          </pre>,
        );
        continue;
      }

      // 分隔线
      if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
        out.push(<hr key={`b-${blockKey++}`} className="library-hr" />);
        i++;
        continue;
      }

      // 标题
      const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const text = headingMatch[2];
        const key = `b-${blockKey++}`;
        const children = renderInlineMarkdown(text, highlightTerms, key);
        if (level === 1) out.push(<h1 key={key}>{children}</h1>);
        else if (level === 2) out.push(<h2 key={key}>{children}</h2>);
        else if (level === 3) out.push(<h3 key={key}>{children}</h3>);
        else out.push(<h4 key={key}>{children}</h4>);
        i++;
        continue;
      }

      // 引用块
      if (trimmed.startsWith('>')) {
        const quoteLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i++;
        }
        const key = `b-${blockKey++}`;
        out.push(
          <blockquote key={key} className="library-blockquote">
            {quoteLines.map((ql, qIdx) => (
              <p key={`${key}-q-${qIdx}`}>
                {renderInlineMarkdown(ql, highlightTerms, `${key}-qt-${qIdx}`)}
              </p>
            ))}
          </blockquote>,
        );
        continue;
      }

      // 表格
      if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
        const headerCells = parseTableRow(trimmed);
        i += 2;
        const bodyRows: string[][] = [];
        while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
          bodyRows.push(parseTableRow(lines[i]));
          i++;
        }
        const key = `b-${blockKey++}`;
        out.push(
          <div key={key} className="library-table-wrap">
            <table className="library-table">
              <thead>
                <tr>
                  {headerCells.map((cell, ci) => (
                    <th key={`${key}-th-${ci}`}>
                      {renderInlineMarkdown(cell, highlightTerms, `${key}-thc-${ci}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {bodyRows.map((row, ri) => (
                  <tr key={`${key}-tr-${ri}`}>
                    {headerCells.map((_, ci) => (
                      <td key={`${key}-td-${ri}-${ci}`}>
                        {renderInlineMarkdown(row[ci] ?? '', highlightTerms, `${key}-tdc-${ri}-${ci}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
        continue;
      }

      // 无序列表
      if (/^[-*+]\s+/.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^[-*+]\s+/, ''));
          i++;
        }
        const key = `b-${blockKey++}`;
        out.push(
          <ul key={key} className="library-list">
            {items.map((item, idx) => (
              <li key={`${key}-li-${idx}`}>
                {renderInlineMarkdown(item, highlightTerms, `${key}-lit-${idx}`)}
              </li>
            ))}
          </ul>,
        );
        continue;
      }

      // 有序列表
      if (/^\d+\.\s+/.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
          i++;
        }
        const key = `b-${blockKey++}`;
        out.push(
          <ol key={key} className="library-list library-list-ol">
            {items.map((item, idx) => (
              <li key={`${key}-li-${idx}`}>
                {renderInlineMarkdown(item, highlightTerms, `${key}-lit-${idx}`)}
              </li>
            ))}
          </ol>,
        );
        continue;
      }

      // 普通段落（合并相邻非特殊行）
      const paraLines: string[] = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (
          !cur ||
          cur.startsWith('```') ||
          /^(#{1,4})\s+/.test(cur) ||
          cur.startsWith('>') ||
          /^(?:-{3,}|\*{3,}|_{3,})$/.test(cur) ||
          /^[-*+]\s+/.test(cur) ||
          /^\d+\.\s+/.test(cur) ||
          (cur.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
        ) {
          break;
        }
        paraLines.push(lines[i]);
        i++;
      }
      const key = `b-${blockKey++}`;
      out.push(
        <p key={key}>
          {renderInlineMarkdown(paraLines.join(' '), highlightTerms, key)}
        </p>,
      );
    }

    return out;
  }, [content, highlightTerms]);

  return <article className={`library-md library-md-${fontSize}`}>{blocks}</article>;
}

interface LibraryPanelProps {
  onBackToChart?: () => void;
  onOpenSync?: () => void;
}

export default function LibraryPanel({ onBackToChart, onOpenSync }: LibraryPanelProps) {
  const { libraryDocs, libraryVersion, status, triggerLibraryRescan } = useSyncEngine();

  const [activeCategory, setActiveCategory] = useState<string>('全部');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [query, setQuery] = useState('');
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [mobileShowReader, setMobileShowReader] = useState(false);
  const [fontSize, setFontSize] = useState<ReaderFontSize>('md');

  const [scanning, setScanning] = useState(false);
  const [scanNotice, setScanNotice] = useState<string>('');
  const [cachingId, setCachingId] = useState<string | null>(null);
  const [cacheError, setCacheError] = useState<string>('');

  const [tauriCachedMap, setTauriCachedMap] = useState<Record<string, CachedFileInfo>>({});
  const [webCachedIds, setWebCachedIds] = useState<Record<string, boolean>>({});
  const readerScrollRef = useRef<HTMLDivElement>(null);

  const isTauri = isTauriRuntime();
  const isOnline = status === 'online' || status === 'syncing';

  const refreshCachedFiles = useCallback(async () => {
    if (isTauriRuntime()) {
      const files = await listCachedFiles();
      const map: Record<string, CachedFileInfo> = {};
      for (const f of files) {
        map[f.docId] = f;
      }
      setTauriCachedMap(map);
      return;
    }

    if (typeof window !== 'undefined' && 'caches' in window) {
      try {
        const cache = await window.caches.open(WEB_CACHE_NAME);
        const keys = await cache.keys();
        const nextMap: Record<string, boolean> = {};
        for (const req of keys) {
          const url = new URL(req.url);
          const prefix = '/__ziwei_offline_file__/';
          if (url.pathname.startsWith(prefix)) {
            const docId = decodeURIComponent(url.pathname.slice(prefix.length));
            nextMap[docId] = true;
          }
        }
        setWebCachedIds(nextMap);
      } catch {
        // Cache API unavailable in insecure context
      }
    }
  }, []);

  useEffect(() => {
    void refreshCachedFiles();
  }, [refreshCachedFiles, libraryVersion]);

  const highlightTerms = useMemo(
    () =>
      query
        .trim()
        .split(/\s+/)
        .map(t => t.trim())
        .filter(Boolean),
    [query],
  );

  const searchResults = useMemo(() => {
    const rawResults = searchLibraryDocs(libraryDocs, query, activeCategory);
    if (typeFilter === 'text') {
      return rawResults.filter(r => r.doc.isText);
    }
    if (typeFilter === 'attachments') {
      return rawResults.filter(r => !r.doc.isText);
    }
    return rawResults;
  }, [libraryDocs, query, activeCategory, typeFilter]);

  const selectedDoc: LibraryDocFull | null = useMemo(() => {
    if (!searchResults.length) return null;
    if (selectedDocId) {
      const hit = searchResults.find(r => r.doc.docId === selectedDocId);
      if (hit) return hit.doc;
    }
    return searchResults[0].doc;
  }, [searchResults, selectedDocId]);

  useEffect(() => {
    if (readerScrollRef.current) {
      readerScrollRef.current.scrollTop = 0;
    }
  }, [selectedDoc?.docId]);

  const textCount = useMemo(() => libraryDocs.filter(d => d.isText).length, [libraryDocs]);
  const attachmentCount = useMemo(() => libraryDocs.filter(d => !d.isText).length, [libraryDocs]);

  const handleRescan = async () => {
    if (scanning || !isOnline) return;
    setScanning(true);
    setScanNotice('');
    try {
      const res = await triggerLibraryRescan();
      if (res) {
        const changed = res.added + res.updated + res.deleted;
        setScanNotice(
          changed > 0
            ? `已同步：新增 ${res.added} · 更新 ${res.updated} · 移除 ${res.deleted}`
            : `典籍已是最新（共 ${res.total} 份）`,
        );
      }
    } catch (err) {
      setScanNotice(err instanceof Error ? err.message : '扫描失败');
    } finally {
      setScanning(false);
      setTimeout(() => setScanNotice(''), 4000);
    }
  };

  const handleSelectDoc = (doc: LibraryDocFull) => {
    setSelectedDocId(doc.docId);
    setCacheError('');
    setMobileShowReader(true);
  };

  const handleOnlinePreview = (doc: LibraryDocFull) => {
    const url = buildAuthorizedFileUrl(doc.docId);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleCacheAttachment = async (doc: LibraryDocFull) => {
    const fileName = getFileNameFromRelPath(doc.relPath, doc.title, doc.ext);
    setCachingId(doc.docId);
    setCacheError('');
    try {
      if (isTauri) {
        await cacheLibraryFile(doc.docId, fileName);
        await refreshCachedFiles();
      } else {
        const res = await clientApiFetch(`/api/library/file/${encodeURIComponent(doc.docId)}`);
        if (!res.ok) {
          throw new Error(`下载失败 (${res.status})`);
        }
        const blob = await res.blob();
        if ('caches' in window) {
          const cache = await window.caches.open(WEB_CACHE_NAME);
          await cache.put(
            webCacheKey(doc.docId),
            new Response(blob, {
              headers: {
                'Content-Type': blob.type || 'application/octet-stream',
                'X-Ziwei-Filename': encodeURIComponent(fileName),
              },
            }),
          );
          await refreshCachedFiles();
        } else {
          // 非安全上下文无法使用 Cache API 时直接触发浏览器本地下载保存
          const objUrl = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = objUrl;
          a.download = fileName;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(objUrl), 3000);
        }
      }
    } catch (err) {
      setCacheError(err instanceof Error ? err.message : '缓存失败');
    } finally {
      setCachingId(null);
    }
  };

  const handleOpenCachedAttachment = async (doc: LibraryDocFull) => {
    setCacheError('');
    try {
      if (isTauri) {
        const cached = tauriCachedMap[doc.docId];
        if (cached) {
          await openCachedFile(cached.localPath);
        }
        return;
      }
      if ('caches' in window) {
        const cache = await window.caches.open(WEB_CACHE_NAME);
        const matched = await cache.match(webCacheKey(doc.docId));
        if (matched) {
          const blob = await matched.blob();
          const objUrl = URL.createObjectURL(blob);
          window.open(objUrl, '_blank', 'noopener,noreferrer');
          setTimeout(() => URL.revokeObjectURL(objUrl), 60000);
        }
      }
    } catch (err) {
      setCacheError(err instanceof Error ? err.message : '打开缓存失败');
    }
  };

  const handleRemoveCachedAttachment = async (doc: LibraryDocFull) => {
    setCacheError('');
    try {
      if (isTauri) {
        const cached = tauriCachedMap[doc.docId];
        if (cached) {
          await removeCachedFile(cached.localPath);
          await refreshCachedFiles();
        }
        return;
      }
      if ('caches' in window) {
        const cache = await window.caches.open(WEB_CACHE_NAME);
        await cache.delete(webCacheKey(doc.docId));
        await refreshCachedFiles();
      }
    } catch (err) {
      setCacheError(err instanceof Error ? err.message : '移除缓存失败');
    }
  };

  const renderAttachmentView = (doc: LibraryDocFull) => {
    const fileName = getFileNameFromRelPath(doc.relPath, doc.title, doc.ext);
    const tauriCached = tauriCachedMap[doc.docId];
    const webCached = Boolean(webCachedIds[doc.docId]);
    const isCached = Boolean(tauriCached || webCached);
    const isBusy = cachingId === doc.docId;

    return (
      <div className="library-attachment-card">
        <div className="library-attachment-header">
          <span className="library-ext-pill">{doc.ext.replace('.', '').toUpperCase() || 'FILE'}</span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontFamily: 'var(--font-serif)', fontSize: '18px', fontWeight: 700, color: 'var(--tx-0)' }}>
              {doc.title}
            </div>
            <div style={{ fontSize: '11.5px', color: 'var(--tx-3)', fontFamily: 'var(--font-mono)', marginTop: '3px', wordBreak: 'break-all' }}>
              {doc.relPath}
            </div>
          </div>
        </div>

        <div className="library-attachment-meta">
          <span>分类：{doc.category}</span>
          <span>大小：{formatBytes(doc.sizeBytes)}</span>
          <span>更新：{formatDateTime(doc.mtimeMs)}</span>
          {isCached && <span style={{ color: 'var(--lu)', fontWeight: 600 }}>● 已离线缓存</span>}
        </div>

        {doc.excerpt && (
          <p style={{ fontSize: '13px', color: 'var(--tx-2)', lineHeight: 1.7, margin: '12px 0' }}>
            {doc.excerpt}
          </p>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '16px' }}>
          <button
            type="button"
            className="btn-ghost"
            onClick={() => handleOnlinePreview(doc)}
            disabled={!isOnline}
            title={isOnline ? '从主机流式在线预览' : '离线状态请先打开本地缓存'}
          >
            在线预览 ↗
          </button>

          {!isCached ? (
            <button
              type="button"
              className="btn-primary"
              onClick={() => handleCacheAttachment(doc)}
              disabled={!isOnline || isBusy}
            >
              {isBusy ? '正在下载缓存…' : '离线缓存到本地'}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn-primary"
                onClick={() => handleOpenCachedAttachment(doc)}
              >
                已缓存 · 打开
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => handleRemoveCachedAttachment(doc)}
                style={{ color: 'var(--ji)' }}
              >
                删除缓存
              </button>
            </>
          )}
        </div>

        {tauriCached && (
          <div style={{ marginTop: '12px', fontSize: '11px', color: 'var(--tx-3)', fontFamily: 'var(--font-mono)', wordBreak: 'break-all' }}>
            本地路径：{tauriCached.localPath}
          </div>
        )}

        {cacheError && (
          <div style={{ marginTop: '10px', fontSize: '12px', color: 'var(--ji)' }}>
            {cacheError}
          </div>
        )}

        {isImageExt(doc.ext) && isOnline && (
          <div style={{ marginTop: '18px', border: '1px solid var(--bdr-med)', borderRadius: 'var(--r-sm)', padding: '10px', background: 'var(--bg-0)' }}>
            <img
              src={buildAuthorizedFileUrl(doc.docId)}
              alt={fileName}
              style={{ maxWidth: '100%', height: 'auto', display: 'block', margin: '0 auto', borderRadius: '4px' }}
            />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="library-workspace">
      {/* 顶部工具栏 */}
      <div className="library-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
          {onBackToChart && (
            <button type="button" onClick={onBackToChart} className="btn-ghost" style={{ padding: '4px 10px' }}>
              ← 返回命盘
            </button>
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontFamily: 'var(--font-serif)', fontSize: '16px', fontWeight: 700, color: 'var(--tx-0)' }}>
                典籍资料库
              </span>
              <span className="library-version-badge">v{libraryVersion}</span>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--tx-3)' }}>
              已离线缓存 {textCount} 篇文本典籍 · {attachmentCount} 份原始附件
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {scanNotice && (
            <span style={{ fontSize: '11.5px', color: 'var(--ac-dim)' }}>{scanNotice}</span>
          )}
          <button
            type="button"
            onClick={handleRescan}
            disabled={!isOnline || scanning}
            className="btn-ghost"
            title={isOnline ? '扫描主机 docs/命理资料/ 增量变更' : '离线状态无法扫描主机目录'}
          >
            {scanning ? '扫描中…' : '刷新扫描'}
          </button>
        </div>
      </div>

      {/* 分类标签 + 类型筛选 + 离线搜索 */}
      <div className="library-filter-bar">
        <div className="library-category-tabs" role="tablist" aria-label="典籍分类">
          {CATEGORIES.map(cat => {
            const active = activeCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveCategory(cat)}
                className={`library-tab-btn ${active ? 'active' : ''}`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        <div className="library-controls-row">
          <div className="library-type-toggle">
            {(
              [
                { key: 'all', label: '全部' },
                { key: 'text', label: '仅看文本' },
                { key: 'attachments', label: '原始附件' },
              ] as const
            ).map(item => (
              <button
                key={item.key}
                type="button"
                onClick={() => setTypeFilter(item.key)}
                className={`library-type-btn ${typeFilter === item.key ? 'active' : ''}`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="library-search-wrap">
            <input
              type="search"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="100% 离线全文检索：《天机道》、星曜、格局、笔记…"
              className="input-base"
              style={{ padding: '6px 10px', fontSize: '12.5px' }}
            />
          </div>
        </div>
      </div>

      {/* 主体：目录列表 + 阅读器 */}
      {libraryDocs.length === 0 ? (
        <div className="library-empty-state">
          <TaijiIcon size={34} ring style={{ opacity: 0.28, color: 'var(--ac)' }} />
          <div style={{ fontFamily: 'var(--font-serif)', fontSize: '16px', fontWeight: 600, color: 'var(--tx-0)' }}>
            本地尚未同步典籍资料库
          </div>
          <p style={{ fontSize: '12.5px', color: 'var(--tx-2)', maxWidth: '380px', lineHeight: 1.7 }}>
            连接 Linux 主机后，系统会自动将《天机道》教材、听课笔记、视频精读与校勘资料全量缓存到本地，断网亦可随时全文检索与阅读。
          </p>
          {onOpenSync && (
            <button type="button" onClick={onOpenSync} className="btn-primary">
              打开同步与配对中心
            </button>
          )}
        </div>
      ) : (
        <div className="library-body-grid">
          {/* 左侧文档目录 */}
          <aside className={`library-list-pane ${mobileShowReader ? 'mobile-pane-hidden' : ''}`}>
            <div className="library-list-meta">
              <span>共匹配 {searchResults.length} 份</span>
              {!isOnline && <span style={{ color: 'var(--ac-dim)' }}>离线阅读中</span>}
            </div>
            <div className="library-list-scroll">
              {searchResults.length === 0 ? (
                <div style={{ padding: '24px 14px', textAlign: 'center', fontSize: '12px', color: 'var(--tx-3)' }}>
                  未检索到匹配“{query}”的典籍内容
                </div>
              ) : (
                searchResults.map(({ doc, snippet }) => {
                  const isActive = selectedDoc?.docId === doc.docId;
                  const cachedBadge = Boolean(tauriCachedMap[doc.docId] || webCachedIds[doc.docId]);
                  return (
                    <button
                      key={doc.docId}
                      type="button"
                      onClick={() => handleSelectDoc(doc)}
                      className={`library-doc-item ${isActive ? 'active' : ''}`}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                        <span className="library-doc-cat">{doc.category}</span>
                        <span style={{ fontSize: '10px', fontFamily: 'var(--font-mono)', color: 'var(--tx-3)' }}>
                          {doc.isText ? '文本' : doc.ext.replace('.', '').toUpperCase()}
                          {cachedBadge ? ' · 已缓存' : ''}
                        </span>
                      </div>
                      <div className="library-doc-title">
                        {highlightText(doc.title, highlightTerms, `t-${doc.docId}`)}
                      </div>
                      {snippet && (
                        <div className="library-doc-snippet">
                          {highlightText(snippet, highlightTerms, `s-${doc.docId}`)}
                        </div>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* 右侧正文阅读器 */}
          <section className={`library-reader-pane ${!mobileShowReader ? 'mobile-reader-standby' : ''}`}>
            {selectedDoc ? (
              <>
                <div className="library-reader-header">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                    <button
                      type="button"
                      onClick={() => setMobileShowReader(false)}
                      className="btn-ghost library-mobile-back"
                      style={{ padding: '4px 8px', fontSize: '12px' }}
                    >
                      ← 目录
                    </button>
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontFamily: 'var(--font-serif)',
                          fontSize: '15px',
                          fontWeight: 700,
                          color: 'var(--tx-0)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {selectedDoc.title}
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--tx-3)', fontFamily: 'var(--font-mono)' }}>
                        {selectedDoc.category} · {selectedDoc.relPath} · {formatBytes(selectedDoc.sizeBytes)}
                      </div>
                    </div>
                  </div>

                  {selectedDoc.isText && (
                    <div className="library-font-controls" aria-label="正文字号">
                      {(
                        [
                          { key: 'sm', label: '小' },
                          { key: 'md', label: '中' },
                          { key: 'lg', label: '大' },
                        ] as const
                      ).map(item => (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => setFontSize(item.key)}
                          className={`library-font-btn ${fontSize === item.key ? 'active' : ''}`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div ref={readerScrollRef} className="library-reader-scroll">
                  {selectedDoc.isText ? (
                    selectedDoc.contentMd ? (
                      <SafeMarkdownView
                        content={selectedDoc.contentMd}
                        highlightTerms={highlightTerms}
                        fontSize={fontSize}
                      />
                    ) : (
                      <div style={{ padding: '24px', textAlign: 'center', fontSize: '13px', color: 'var(--tx-3)' }}>
                        该文本正文尚未拉取完成，请点击同步后再试。
                      </div>
                    )
                  ) : (
                    renderAttachmentView(selectedDoc)
                  )}
                </div>
              </>
            ) : (
              <div className="library-empty-state">
                <p style={{ fontSize: '13px', color: 'var(--tx-3)' }}>从左侧选择一篇典籍开始阅读</p>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
