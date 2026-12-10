import { useEffect } from 'react';
import { SEVERITY } from '../utils/insights';
import { formatTime } from '../utils/format';

const DISMISS_MS = { critical: 14000, warning: 9000, info: 7000 };

function Toast({ toast, onDismiss, onShow }) {
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(toast.toastId), DISMISS_MS[toast.severity] ?? 8000);
    return () => clearTimeout(timer);
  }, [toast, onDismiss]);

  const color = SEVERITY[toast.severity]?.color;
  return (
    <div className={`alert-toast ${toast.severity}`} style={{ '--tone': color }} role={toast.severity === 'critical' ? 'alert' : 'status'}>
      <span className="alert-toast-icon" aria-hidden="true">{toast.icon}</span>
      <div className="alert-toast-body">
        <div className="alert-toast-title">
          {toast.title}
          {toast.mile != null && (
            <span className="alert-toast-meta">
              mile {Math.round(toast.mile).toLocaleString()} · {formatTime(toast.eta)}
            </span>
          )}
        </div>
        {toast.detail && <p className="alert-toast-detail">{toast.detail}</p>}
        {toast.advice && <p className="alert-toast-advice">{toast.advice}</p>}
        {toast.lat != null && (
          <button type="button" className="text-button" onClick={() => onShow(toast)}>
            Show on map
          </button>
        )}
      </div>
      <button type="button" className="alert-toast-close" onClick={() => onDismiss(toast.toastId)} aria-label="Dismiss alert">
        ×
      </button>
    </div>
  );
}

/** Alerts raised while the truck moves along the route (play or slider). */
export default function AlertToasts({ toasts, onDismiss, onShow }) {
  if (!toasts.length) return null;
  return (
    <div className="alert-toasts" aria-live="polite">
      {toasts.map((toast) => (
        <Toast key={toast.toastId} toast={toast} onDismiss={onDismiss} onShow={onShow} />
      ))}
    </div>
  );
}
