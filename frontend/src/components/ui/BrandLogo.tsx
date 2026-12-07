import React from 'react';

type LogoSize = 'xs' | 'sm' | 'md' | 'lg';

const BRAND_SIZE_MAP: Record<LogoSize, string> = {
  xs: 'h-5 w-5',
  sm: 'h-8 w-8',
  md: 'h-10 w-10',
  lg: 'h-12 w-12',
};

export const BrandLogo: React.FC<{ size?: LogoSize; className?: string }> = ({
  size = 'sm',
  className = '',
}) => (
  <svg
    viewBox="0 0 32 32"
    fill="none"
    aria-hidden="true"
    className={`shrink-0 ${BRAND_SIZE_MAP[size]} ${className}`}
  >
    <rect width="32" height="32" rx="8" fill="#0F5E4E" />
    <rect x="7" y="9" width="13" height="2.6" rx="1.3" fill="#FFFFFF" />
    <rect x="7" y="14.7" width="18" height="2.6" rx="1.3" fill="#FFFFFF" fillOpacity="0.92" />
    <rect x="7" y="20.4" width="10" height="2.6" rx="1.3" fill="#FFFFFF" fillOpacity="0.82" />
    <circle cx="22.5" cy="21.7" r="2.2" fill="#F59E0B" />
  </svg>
);

const PROC_DIM: Record<LogoSize, string> = {
  xs: 'h-3.5 w-3.5',
  sm: 'h-5 w-5',
  md: 'h-10 w-10',
  lg: 'h-12 w-12',
};

export const ProcessingLogo: React.FC<{
  size?: LogoSize;
  label?: string;
  sublabel?: string;
  tone?: 'pine' | 'light';
  className?: string;
}> = ({ size = 'md', label, sublabel, tone = 'pine', className = '' }) => {
  const strokePrimary = tone === 'light' ? '#FFFFFF' : '#0F5E4E';
  const trackColor = tone === 'light' ? 'rgba(255,255,255,0.28)' : '#E7E5E4';
  const accentColor = tone === 'light' ? '#FCD34D' : '#D97706';
  const showInnerGlyph = size === 'md' || size === 'lg';

  const emblem = (
    <span className={`relative inline-flex shrink-0 items-center justify-center ${PROC_DIM[size]} ${className}`}>
      <svg
        viewBox="0 0 40 40"
        fill="none"
        aria-hidden="true"
        className="h-full w-full ss-spin-smooth"
      >
        <circle cx="20" cy="20" r="16" stroke={trackColor} strokeWidth={showInnerGlyph ? '2.75' : '4'} />
        <path
          d="M20 4 A16 16 0 0 1 36 20"
          stroke={strokePrimary}
          strokeWidth={showInnerGlyph ? '3' : '4.5'}
          strokeLinecap="round"
        />
        <circle cx="20" cy="4" r={showInnerGlyph ? '2' : '2.4'} fill={accentColor} />
      </svg>

      {showInnerGlyph && (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="pointer-events-none absolute h-[46%] w-[46%]"
        >
          <rect x="4" y="6" width="11" height="2.4" rx="1.2" fill={strokePrimary} />
          <rect x="4" y="10.8" width="16" height="2.4" rx="1.2" fill={strokePrimary} fillOpacity="0.88" />
          <rect x="4" y="15.6" width="8.5" height="2.4" rx="1.2" fill={strokePrimary} fillOpacity="0.72" />
          <circle cx="17.5" cy="16.8" r="1.9" fill={accentColor} />
        </svg>
      )}
    </span>
  );

  if (!label && !sublabel) {
    return emblem;
  }

  return (
    <div className="flex flex-col items-center justify-center gap-2.5 text-center" role="status" aria-live="polite">
      {emblem}
      {label && <p className="text-sm font-medium text-stone-700">{label}</p>}
      {sublabel && <p className="max-w-sm text-xs text-stone-500">{sublabel}</p>}
    </div>
  );
};

export const ProcessingBanner: React.FC<{
  title: string;
  detail?: string;
  progress?: number;
}> = ({ title, detail, progress }) => (
  <div
    role="status"
    aria-live="polite"
    className="rounded-xl border border-teal-200 bg-teal-50/75 px-4 py-3 text-xs text-stone-800"
  >
    <div className="flex items-center gap-3">
      <ProcessingLogo size="sm" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-stone-900">{title}</p>
        {detail && <p className="mt-0.5 text-[11px] text-stone-600">{detail}</p>}
      </div>
      {typeof progress === 'number' && (
        <span className="font-mono text-[11px] font-semibold text-[#0F5E4E] tabular-nums">
          {Math.min(100, Math.max(0, Math.round(progress)))}%
        </span>
      )}
    </div>
    <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-teal-100">
      {typeof progress === 'number' ? (
        <div
          className="h-full rounded-full bg-[#0F5E4E] transition-all duration-300"
          style={{ width: `${Math.min(100, Math.max(4, progress))}%` }}
        />
      ) : (
        <div className="h-full w-2/5 rounded-full bg-[#0F5E4E] ss-indeterminate-bar" />
      )}
    </div>
  </div>
);
