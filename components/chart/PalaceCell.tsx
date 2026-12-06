import type { Palace, Star } from '@/lib/ziwei/types';
import { STEMS, BRANCHES } from '@/lib/ziwei/constants';

export interface TransitBadge {
  label: string;
  tone: 'year' | 'doujun' | 'month' | 'day' | 'hour';
}

const TRANSIT_BADGE_STYLES: Record<TransitBadge['tone'], React.CSSProperties> = {
  year:   { color: 'var(--quan)',   background: 'rgba(34,80,140,0.08)',  border: '1px solid rgba(34,80,140,0.26)' },
  doujun: { color: 'var(--ac-dim)', background: 'var(--ac-bg)',          border: '1px solid var(--ac-bdr)' },
  month:  { color: 'var(--lu)',     background: 'rgba(42,110,73,0.09)',  border: '1px solid rgba(42,110,73,0.28)' },
  day:    { color: 'var(--seal)',   background: 'rgba(166,52,41,0.09)',  border: '1px solid rgba(166,52,41,0.28)' },
  hour:   { color: 'var(--tx-0)',   background: 'rgba(25,24,22,0.08)',   border: '1px solid var(--bdr-heavy)' },
};

interface PalaceCellProps {
  palace: Palace;
  isSelected?: boolean;
  isSanFang?: boolean;
  isTransitFocus?: boolean;
  transitBadges?: TransitBadge[];
  isOpaque?: boolean;
  overlayStarSiHua?: Record<string, string>;
  overlayLabel?: string;
  onClick?: () => void;
  onStarClick?: (star: Star) => void;
  onSiHuaBadgeClick?: (starName: string, siHua: string) => void;
}

const SIHUA_STYLES: Record<string, React.CSSProperties> = {
  '禄': { color: 'var(--lu)',   background: 'rgba(42,110,73,0.09)',  borderColor: 'rgba(42,110,73,0.28)' },
  '权': { color: 'var(--quan)', background: 'rgba(34,80,140,0.09)',  borderColor: 'rgba(34,80,140,0.28)' },
  '科': { color: 'var(--ke)',   background: 'rgba(154,116,42,0.10)', borderColor: 'rgba(154,116,42,0.30)' },
  '忌': { color: 'var(--ji)',   background: 'rgba(166,52,41,0.09)',  borderColor: 'rgba(166,52,41,0.28)' },
};

function SiHuaBadge({
  siHua,
  overlay,
  label,
  onClick,
}: {
  siHua: string;
  overlay?: boolean;
  label?: string;
  onClick?: (e: React.MouseEvent) => void;
}) {
  return (
    <span
      onClick={onClick}
      style={{
        ...(SIHUA_STYLES[siHua] ?? {}),
        fontSize: '9px',
        fontFamily: 'var(--font-mono)',
        fontWeight: 600,
        padding: '0 4px',
        lineHeight: '15px',
        borderRadius: '2px',
        borderWidth: '1px',
        borderStyle: overlay ? 'dashed' : 'solid',
        cursor: onClick ? 'pointer' : 'default',
        display: 'inline-flex',
        alignItems: 'center',
        gap: '1px',
        opacity: overlay ? 0.88 : 1,
        flexShrink: 0,
      }}
    >
      {overlay && label && <span style={{ opacity: 0.65, fontSize: '8px' }}>{label}</span>}
      {siHua}
    </span>
  );
}

export default function PalaceCell({
  palace,
  isSelected,
  isSanFang,
  isTransitFocus,
  transitBadges,
  overlayStarSiHua,
  overlayLabel,
  onClick,
  onStarClick,
  onSiHuaBadgeClick,
}: PalaceCellProps) {
  const { branch, stem, name, stars, daXianAge, changSheng, isCurrentDaXian, isMingGong, isShenGong } = palace;
  const ganzhi = `${STEMS[stem]}${BRANCHES[branch]}`;

  const majorStars = stars.filter(s => s.type === 'major');
  const luckyStars = stars.filter(s => s.type === 'lucky');
  const shaStars   = stars.filter(s => s.type === 'sha');
  const minorStars = stars.filter(s => s.type === 'minor');

  let bg = 'var(--surface)';
  let boxShadow = 'none';

  if (isSelected) {
    bg = 'rgba(154,116,42,0.06)';
    boxShadow = 'inset 0 0 0 1.5px var(--ac)';
  } else if (isSanFang) {
    bg = 'rgba(34,80,140,0.045)';
    boxShadow = 'inset 0 0 0 1px rgba(34,80,140,0.22)';
  } else if (isTransitFocus) {
    bg = 'rgba(166,52,41,0.035)';
    boxShadow = 'inset 0 0 0 1px rgba(166,52,41,0.28)';
  } else if (isCurrentDaXian) {
    bg = 'rgba(154,116,42,0.03)';
  } else if (isMingGong) {
    bg = 'rgba(166,52,41,0.025)';
  }

  return (
    <div
      className="palace-cell"
      onClick={onClick}
      style={{
        background: bg,
        borderBottom: '1px solid var(--bdr-med)',
        borderRight: '1px solid var(--bdr-med)',
        boxShadow,
        padding: '7px 8px 6px',
        cursor: 'pointer',
        minHeight: '94px',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        gap: '2px',
        transition: 'background 0.14s ease',
        position: 'relative',
      }}
      onMouseEnter={e => {
        if (!isSelected) (e.currentTarget as HTMLElement).style.background = 'var(--bg-0)';
      }}
      onMouseLeave={e => {
        if (!isSelected) (e.currentTarget as HTMLElement).style.background = bg;
      }}
    >
      {/* 大限年龄（右上角） */}
      {daXianAge && (
        <div
          className="palace-da-xian"
          style={{
            position: 'absolute',
            top: '6px',
            right: '6px',
            fontSize: '9px',
            fontFamily: 'var(--font-mono)',
            color: isCurrentDaXian ? 'var(--ac-dim)' : 'var(--tx-3)',
            fontWeight: isCurrentDaXian ? 700 : 400,
          }}
        >
          {daXianAge[0]}–{daXianAge[1]}
        </div>
      )}

      {/* 宫名与命/身朱砂印标 */}
      <div className="palace-header" style={{ display: 'flex', alignItems: 'center', gap: '4px', paddingRight: '32px' }}>
        <span
          style={{
            fontFamily: 'var(--font-serif)',
            fontSize: '11px',
            fontWeight: isMingGong || isShenGong ? 700 : 600,
            color: isMingGong ? 'var(--seal)' : isShenGong ? 'var(--quan)' : 'var(--tx-2)',
            letterSpacing: '0.02em',
          }}
        >
          {name}
        </span>
        {isMingGong && (
          <span
            style={{
              fontSize: '8px',
              fontWeight: 700,
              color: 'var(--seal)',
              background: 'rgba(166,52,41,0.08)',
              border: '1px solid rgba(166,52,41,0.34)',
              padding: '0 3px',
              borderRadius: '2px',
              lineHeight: '13px',
            }}
          >
            命
          </span>
        )}
        {isShenGong && (
          <span
            style={{
              fontSize: '8px',
              fontWeight: 700,
              color: 'var(--quan)',
              background: 'rgba(34,80,140,0.08)',
              border: '1px solid rgba(34,80,140,0.30)',
              padding: '0 3px',
              borderRadius: '2px',
              lineHeight: '13px',
            }}
          >
            身
          </span>
        )}
      </div>

      {/* 干支与长生十二神 + 流运标 */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '4px',
          marginBottom: '2px',
          lineHeight: 1.35,
        }}
      >
        <span
          style={{
            fontSize: '9px',
            fontFamily: 'var(--font-mono)',
            color: 'var(--tx-3)',
          }}
        >
          {ganzhi}
          {changSheng ? ` · ${changSheng}` : ''}
        </span>
        {transitBadges && transitBadges.length > 0 && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px', flexShrink: 0 }}>
            {transitBadges.map((b, idx) => (
              <span
                key={`${b.tone}-${idx}`}
                style={{
                  ...TRANSIT_BADGE_STYLES[b.tone],
                  fontSize: '8px',
                  fontWeight: 700,
                  padding: '0 3px',
                  borderRadius: '2px',
                  lineHeight: '13px',
                }}
              >
                {b.label}
              </span>
            ))}
          </span>
        )}
      </div>

      {/* 主星 */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '2px' }}>
        {majorStars.length === 0 && (
          <span style={{ fontSize: '10px', color: 'var(--tx-3)', opacity: 0.55, fontFamily: 'var(--font-serif)' }}>
            空宫
          </span>
        )}
        {majorStars.map(star => {
          const overlaySiHua = overlayStarSiHua?.[star.name];
          const brightnessColor =
            star.brightness === 'bright'
              ? '#6E4B12'
              : star.brightness === 'dim'
                ? '#9D8E78'
                : '#4D4539';
          return (
            <div key={star.name} style={{ display: 'flex', alignItems: 'center', gap: '3px', flexWrap: 'wrap' }}>
              <span
                className="palace-major-star"
                onClick={e => {
                  e.stopPropagation();
                  onStarClick?.(star);
                }}
                style={{
                  fontFamily: 'var(--font-serif)',
                  fontSize: '13.5px',
                  fontWeight: 700,
                  color: brightnessColor,
                  cursor: 'pointer',
                  lineHeight: 1.25,
                  transition: 'opacity 0.12s',
                }}
                onMouseEnter={e => {
                  (e.currentTarget as HTMLElement).style.opacity = '0.72';
                }}
                onMouseLeave={e => {
                  (e.currentTarget as HTMLElement).style.opacity = '1';
                }}
              >
                {star.name}
              </span>
              {star.brightnessRaw && (
                <span style={{ fontSize: '9px', color: 'var(--tx-3)', lineHeight: 1 }}>
                  {star.brightnessRaw}
                </span>
              )}
              {star.siHua && (
                <SiHuaBadge
                  siHua={star.siHua}
                  onClick={e => {
                    e.stopPropagation();
                    onSiHuaBadgeClick?.(star.name, star.siHua!);
                  }}
                />
              )}
              {overlaySiHua && (
                <SiHuaBadge
                  siHua={overlaySiHua}
                  overlay
                  label={overlayLabel}
                  onClick={e => {
                    e.stopPropagation();
                    onSiHuaBadgeClick?.(star.name, overlaySiHua);
                  }}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* 吉星 */}
      {luckyStars.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '3px', marginTop: '1px' }}>
          {luckyStars.map(s => {
            const overlaySiHua = overlayStarSiHua?.[s.name];
            return (
              <span
                key={s.name}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '2px', fontSize: '9px', color: 'var(--quan)' }}
              >
                {s.name}
                {s.brightnessRaw && <span style={{ color: 'var(--tx-3)' }}>{s.brightnessRaw}</span>}
                {s.siHua && <SiHuaBadge siHua={s.siHua} />}
                {overlaySiHua && (
                  <SiHuaBadge
                    siHua={overlaySiHua}
                    overlay
                    label={overlayLabel}
                    onClick={e => {
                      e.stopPropagation();
                      onSiHuaBadgeClick?.(s.name, overlaySiHua);
                    }}
                  />
                )}
              </span>
            );
          })}
        </div>
      )}

      {/* 煞星 */}
      {shaStars.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '3px' }}>
          {shaStars.map(s => (
            <span key={s.name} style={{ fontSize: '9px', color: 'var(--ji)', opacity: 0.85 }}>
              {s.name}
              {s.brightnessRaw && <span style={{ color: 'var(--tx-3)' }}>{s.brightnessRaw}</span>}
            </span>
          ))}
        </div>
      )}

      {/* 杂曜 */}
      {minorStars.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '3px' }}>
          {minorStars.map(s => (
            <span key={s.name} style={{ fontSize: '9px', color: 'var(--tx-3)', opacity: 0.85 }}>
              {s.name}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
