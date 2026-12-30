'use client';
import React from 'react';
import { Icon, IconName } from './Icons';

export type ColorTone = 'blue' | 'green' | 'orange' | 'purple' | 'teal' | 'pink' | 'red' | 'gray';

export const Group: React.FC<{
  title?: React.ReactNode;
  footer?: React.ReactNode;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ title, footer, right, children, className = '' }) => (
  <div className={`group ${className}`}>
    {title && (
      <div className="g-title">
        <span>{title}</span>
        {right && <span className="g-title-right">{right}</span>}
      </div>
    )}
    <div className="card">{children}</div>
    {footer && <div className="g-footer">{footer}</div>}
  </div>
);

export const Row: React.FC<{
  icon?: IconName;
  iconColor?: ColorTone;
  title: React.ReactNode;
  sub?: React.ReactNode;
  right?: React.ReactNode;
  arrow?: boolean;
  onClick?: () => void;
  danger?: boolean;
}> = ({ icon, iconColor = 'blue', title, sub, right, arrow, onClick, danger }) => {
  const clickable = !!onClick;
  return (
    <div className={`row ${clickable ? 'pressable' : ''}`} onClick={onClick} role={clickable ? 'button' : undefined}>
      {icon && (
        <div className={`row-icon c-${iconColor}`}>
          <Icon name={icon} size={20} />
        </div>
      )}
      <div className="row-main">
        <div className={`row-title ${danger ? 'text-danger' : ''}`}>{title}</div>
        {sub && <div className="row-sub">{sub}</div>}
      </div>
      {right && <div className="row-right">{right}</div>}
      {arrow && (
        <span className="chevron">
          <Icon name="chevronR" size={18} stroke={2} />
        </span>
      )}
    </div>
  );
};

export const Switch: React.FC<{ checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }> = ({
  checked, onChange, disabled, label,
}) => (
  <button
    type="button"
    aria-label={label || '开关'}
    className={`switch ${checked ? 'on' : ''}`}
    disabled={disabled}
    onClick={(e) => {
      e.stopPropagation();
      onChange(!checked);
    }}
  >
    <span className="knob" />
  </button>
);

export function Segmented<T extends string>({
  options, value, onChange, size = 'md',
}: {
  options: Array<{ value: T; label: string; badge?: string | number }>;
  value: T;
  onChange: (v: T) => void;
  size?: 'sm' | 'md';
}) {
  const idx = Math.max(0, options.findIndex((o) => o.value === value));
  const n = options.length;
  return (
    <div className={`seg seg-${size}`}>
      <div
        className="seg-thumb"
        style={{
          width: `calc((100% - 8px) / ${n})`,
          transform: `translateX(${idx * 100}%)`,
        }}
      />
      {options.map((o) => (
        <button
          type="button"
          key={o.value}
          className={`seg-item ${o.value === value ? 'on' : ''}`}
          onClick={() => onChange(o.value)}
        >
          <span>{o.label}</span>
          {o.badge !== undefined && <span className="seg-badge">{o.badge}</span>}
        </button>
      ))}
    </div>
  );
}

export const Spinner: React.FC<{ size?: number; light?: boolean }> = ({ size = 16, light }) => (
  <span className={`spin ${light ? 'spin-light' : ''}`} style={{ width: size, height: size }} />
);

export const Badge: React.FC<{ children: React.ReactNode; tone?: ColorTone }> = ({ children, tone = 'blue' }) => (
  <span className={`badge b-${tone}`}>{children}</span>
);

export const Btn: React.FC<{
  children: React.ReactNode;
  variant?: 'primary' | 'soft' | 'ghost' | 'danger' | 'white';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon?: IconName;
  disabled?: boolean;
  onClick?: () => void;
  className?: string;
}> = ({ children, variant = 'soft', size = 'md', loading, icon, disabled, onClick, className = '' }) => (
  <button
    type="button"
    className={`btn btn-${variant} btn-${size} ${className}`}
    disabled={disabled || loading}
    onClick={onClick}
  >
    {loading ? <Spinner size={size === 'sm' ? 13 : 15} light={variant === 'primary' || variant === 'danger'} /> : icon && <Icon name={icon} size={size === 'sm' ? 15 : 17} />}
    <span>{children}</span>
  </button>
);

export const DelayDot: React.FC<{ delay: number | null | undefined; text?: string }> = ({ delay, text }) => {
  const d = delay === undefined ? null : delay;
  const cls = d === null || d <= 0 ? 'bad' : d < 120 ? 'fast' : d < 260 ? 'ok' : 'slow';
  return (
    <span className="delay-wrap">
      <span className={`dot d-${cls}`} />
      <span className={`delay-num d-txt-${cls}`}>{text ?? (d === null || d <= 0 ? '未测' : `${d}ms`)}</span>
    </span>
  );
};
