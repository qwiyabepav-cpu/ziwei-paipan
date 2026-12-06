'use client';

import TaijiIcon from '@/components/ui/TaijiIcon';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'var(--bg-0)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '420px',
          background: 'var(--surface)',
          border: '1px solid var(--bdr-med)',
          borderRadius: 'var(--r-md)',
          boxShadow: 'var(--sh-sm)',
          padding: '28px 24px',
          textAlign: 'center',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            marginBottom: '12px',
            color: 'var(--ac)',
          }}
        >
          <TaijiIcon size={28} ring />
        </div>
        <h2
          style={{
            fontFamily: 'var(--font-serif)',
            fontSize: '16px',
            fontWeight: 700,
            color: 'var(--tx-0)',
            margin: '0 0 8px',
            letterSpacing: '0.06em',
          }}
        >
          页面渲染遇到波动
        </h2>
        <p
          style={{
            fontSize: '13px',
            color: 'var(--tx-2)',
            lineHeight: 1.65,
            margin: '0 0 18px',
          }}
        >
          已保存的命盘卷宗与生辰数据未受影响。若浏览器开启了自动翻译或划词插件，建议对本站关闭后再试。
        </p>
        {error?.message && (
          <p
            style={{
              fontSize: '11px',
              fontFamily: 'var(--font-mono)',
              color: 'var(--tx-3)',
              background: 'var(--bg-0)',
              border: '1px solid var(--bdr)',
              borderRadius: 'var(--r-sm)',
              padding: '6px 10px',
              margin: '0 0 18px',
              wordBreak: 'break-word',
            }}
          >
            {error.message}
          </p>
        )}
        <button type="button" onClick={() => reset()} className="btn-primary">
          重新加载工作台
        </button>
      </div>
    </div>
  );
}
