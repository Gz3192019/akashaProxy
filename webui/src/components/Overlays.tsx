'use client';
import React, { useEffect, useState } from 'react';
import { useController } from '../lib/useController';
import { Icon } from './Icons';

export const Overlays: React.FC = () => {
  const { toasts, confirm, closeConfirm, sheet } = useController();
  const anyOpen = !!sheet || !!confirm;

  useEffect(() => {
    const prev = document.body.style.overflow;
    if (anyOpen) document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [anyOpen]);

  return (
    <>
      <div className="toast-wrap" aria-live="polite">
        {toasts.slice(-2).map((t) => (
          <div key={t.id} className="toast-item">
            <span className="toast-text">{t.text}</span>
            {t.actionLabel && (
              <button
                type="button"
                className="toast-act"
                onClick={() => {
                  t.onAction?.();
                }}
              >
                {t.actionLabel}
              </button>
            )}
          </div>
        ))}
      </div>
      {confirm && (
        <div className="overlay-root">
          <div className="sheet-backdrop" onClick={closeConfirm} />
          <div className="bottom-sheet action-card" role="dialog" aria-modal="true">
            <div className="sheet-handle-wrap"><div className="sheet-handle" /></div>
            <div className="as-body">
              <div className="as-title">{confirm.title}</div>
              <div className="as-msg">{confirm.message}</div>
            </div>
            <div className="as-btns">
              <button type="button" className={`as-primary ${confirm.danger ? 'danger' : ''}`} onClick={() => { confirm.onConfirm(); closeConfirm(); }}>
                {confirm.confirmText}
              </button>
              <button type="button" className="as-cancel" onClick={closeConfirm}>
                取消
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

/** 通用底部抽屉容器：承载节点列表、添加订阅、选应用等内容 */
export const BottomSheet: React.FC<{
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  tall?: boolean;
  headRight?: React.ReactNode;
}> = ({ title, subtitle, onClose, children, footer, tall, headRight }) => {
  const [closing, setClosing] = useState(false);
  const close = () => {
    if (closing) return;
    setClosing(true);
    setTimeout(onClose, 220);
  };
  const closeRef = React.useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const onBack = () => closeRef.current();
    window.addEventListener('aka:sheet-back', onBack);
    return () => window.removeEventListener('aka:sheet-back', onBack);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className={`overlay-root ${closing ? 'closing' : ''}`}>
      <div className="sheet-backdrop" onClick={close} />
      <div className={`bottom-sheet ${tall ? 'sheet-tall' : ''}`} role="dialog" aria-modal="true">
        <div className="sheet-handle-wrap" onClick={close}><div className="sheet-handle" /></div>
        <div className="sheet-head">
          <div className="sheet-head-text">
            <div className="sheet-title">{title}</div>
            {subtitle && <div className="sheet-subtitle">{subtitle}</div>}
          </div>
          {headRight}
          <button type="button" className="sheet-close" onClick={close} aria-label="关闭">
            <Icon name="close" size={16} stroke={2.2} />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-footer">{footer}</div>}
      </div>
    </div>
  );
};
