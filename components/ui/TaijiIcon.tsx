import type { CSSProperties } from 'react';

interface TaijiIconProps {
  size?: number;
  ring?: boolean;
  spin?: boolean;
  className?: string;
  style?: CSSProperties;
}

/** 极简水墨太极图标（纯矢量镂空路径，适配任意宣纸/深色背景） */
export default function TaijiIcon({
  size = 20,
  ring = false,
  spin = false,
  className,
  style,
}: TaijiIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
      style={{
        display: 'inline-block',
        flexShrink: 0,
        animation: spin ? 'taiji-spin 3.6s linear infinite' : undefined,
        ...style,
      }}
    >
      {ring && (
        <circle
          cx="50"
          cy="50"
          r="46.5"
          stroke="currentColor"
          strokeWidth="1.25"
          strokeDasharray="3 2.5"
          opacity="0.38"
        />
      )}
      <circle
        cx="50"
        cy="50"
        r="39"
        stroke="currentColor"
        strokeWidth="2.4"
      />
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M 50 11 A 39 39 0 0 1 50 89 A 19.5 19.5 0 0 1 50 50 A 19.5 19.5 0 0 0 50 11 Z M 50 64.5 A 5.2 5.2 0 1 0 50 74.9 A 5.2 5.2 0 1 0 50 64.5 Z"
        fill="currentColor"
      />
      <circle cx="50" cy="30.5" r="5.2" fill="currentColor" />
    </svg>
  );
}
