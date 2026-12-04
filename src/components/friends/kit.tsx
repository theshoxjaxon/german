'use client';

/** Small flat building blocks of the friends screens (spec 8.3): avatar, skeleton, menu, sheets, toast, switch. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { headingFallback, restoreTarget } from '@/lib/friends';
import { useT } from '@/lib/client/i18n';
import { Icon } from '../ui';

export function FrAvatar({ name, color, large }: { name: string; color: number; large?: boolean }) {
  const initial = ([...name.trim()][0] ?? '?').toUpperCase();
  return <span className={`fr-av${large ? ' fr-av-lg' : ''} av-${color % 8}`} aria-hidden="true">{initial}</span>;
}

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <ul className="fr-list" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => <li key={i} className="fr-skel-row"><span className="fr-skel" /><span className="fr-skel" /></li>)}
    </ul>
  );
}

export function ErrorLine({ text, onRetry }: { text: string; onRetry?: () => void }) {
  const { t } = useT();
  return (
    <div className="fr-err" role="alert">
      <Icon name="alert" /> <span>{t(text)}</span>
      {onRetry && <button type="button" className="btn" onClick={onRetry}>{t('Try again')}</button>}
    </div>
  );
}

/** Left-aligned empty state: no icon, no illustration. */
export function EmptyState({ eyebrow, title, body, children }: { eyebrow?: string; title: string; body?: string; children?: ReactNode }) {
  const { t } = useT();
  return (
    <section className="fr-gap" style={{ textAlign: 'left', paddingBlock: 16 }}>
      {eyebrow && <p className="fr-eyebrow">{t(eyebrow)}</p>}
      <h2 className="fr-h2" style={{ fontSize: 24 }}>{t(title)}</h2>
      {body && <p className="fr-body">{t(body)}</p>}
      {children}
    </section>
  );
}

/** A "..." menu: Escape and outside clicks close it; arrow keys move between items. */
export function OverflowMenu({ items }: { items: { label: string; danger?: boolean; onSelect: () => void }[] }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    wrap.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const away = (e: Event) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); trigger.current?.focus(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const els = [...(wrap.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = els.indexOf(document.activeElement as HTMLElement);
    els[(at + (e.key === 'ArrowDown' ? 1 : -1) + els.length) % els.length]?.focus();
  };
  return (
    <div className="fr-menu-wrap" ref={wrap} onKeyDown={onKey}>
      <button ref={trigger} type="button" className="icon-btn" aria-label={t('More actions')} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name="more" />
      </button>
      {open && (
        <div className="fr-menu" role="menu">
          {items.map((it) => (
            <button key={it.label} type="button" role="menuitem" className={it.danger ? 'is-danger' : undefined}
              onClick={() => { setOpen(false); trigger.current?.focus(); it.onSelect(); }}>{t(it.label)}</button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * A bottom sheet on the native <dialog>: focus trapped, Escape closes. On open, focus goes to the
 * [data-autofocus] element (the safe action; <dialog> ignores the attribute itself). On close it returns
 * to the element that opened the sheet, or to the page heading if that element is gone.
 */
export function FlatSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!d.open) d.showModal();
    d.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    return () => {
      // On a real unmount React has already removed the node (and with it the modal state). Under Strict Mode it is still open: close it first, or the page is inert and focus() does nothing.
      if (d.isConnected && d.open) d.close();
      const heading = headingFallback<HTMLElement>(document);
      const target = restoreTarget(opener, heading);
      if (target && !target.matches('button, a, input, [tabindex]')) target.tabIndex = -1;
      target?.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog ref={ref} className="fr-sheet" aria-labelledby="fr-sheet-title" onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="fr-sheet-body">
        <h2 className="fr-h2" id="fr-sheet-title">{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

export function ConfirmSheet({ title, body, confirmLabel, destructive, busy, onConfirm, onCancel }: {
  title: string; body: string; confirmLabel: string; destructive?: boolean; busy?: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  const { t } = useT();
  return (
    <FlatSheet title={title} onClose={onCancel}>
      <p className="fr-body">{body}</p>
      <div className="fr-sheet-actions">
        <button type="button" className={`btn ${destructive ? 'btn-danger-fill' : 'btn-primary'}`} disabled={busy} aria-busy={busy} onClick={onConfirm}>{busy ? '...' : confirmLabel}</button>
        <button type="button" className="btn" data-autofocus onClick={onCancel}>{t('Cancel')}</button>
      </div>
    </FlatSheet>
  );
}

export function PrivacyToggle({ label, hint, checked, onChange, busy }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; busy?: boolean }) {
  const { t } = useT();
  const id = label.replace(/\W+/g, '-');
  return (
    <div className="fr-switch">
      <div className="fr-sw-text">
        <span className="fr-h3" id={id}>{label}</span>
        {hint && <span className="fr-caption">{hint}</span>}
      </div>
      <button type="button" role="switch" className="fr-sw" aria-checked={checked} aria-labelledby={id} disabled={busy} onClick={() => onChange(!checked)}>
        <i aria-hidden="true" />{t(checked ? 'On' : 'Off')}
      </button>
    </div>
  );
}

/* ---------- toast: role=status, 6 s (30 s with Undo), paused while hovered or focused ---------- */
export interface ToastData { text: string; undoLabel?: string; onUndo?: () => void }
export function useToast() {
  const [toast, setToast] = useState<(ToastData & { id: number }) | null>(null);
  const show = (t: ToastData) => setToast({ ...t, id: Date.now() });
  return { toast, show, dismiss: () => setToast(null) };
}
export function Toast({ toast, onDismiss }: { toast: (ToastData & { id: number }) | null; onDismiss: () => void }) {
  const { t } = useT();
  const [paused, setPaused] = useState(false);
  const ms = toast?.onUndo ? 30_000 : 6_000;
  useEffect(() => {
    if (!toast || paused) return;
    const timer = setTimeout(onDismiss, ms);
    return () => clearTimeout(timer);
  }, [toast, paused, ms, onDismiss]);
  return (
    <div role="status" aria-live="polite">
      {toast && (
        <div className="fr-toast" onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
          <span>{toast.text}</span>
          {toast.onUndo && <button type="button" onClick={() => { toast.onUndo?.(); onDismiss(); }}>{t(toast.undoLabel ?? 'Undo')}</button>}
          <button type="button" aria-label={t('Close')} onClick={onDismiss}><Icon name="x" /></button>
        </div>
      )}
    </div>
  );
}
