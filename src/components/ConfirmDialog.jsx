import { useDismissable } from "./layerStack.js";

// Modal question shown above everything else. Escape (or clicking outside) runs onDismiss.
// buttons: [{ label, onClick, className? }]
export default function ConfirmDialog({ title, message, buttons, onDismiss }) {
  useDismissable(onDismiss);
  return (
    <div className="confirm-overlay" onMouseDown={(e) => e.target === e.currentTarget && onDismiss?.()}>
      <div className="dialog confirm-dialog">
        {title && <h1>{title}</h1>}
        {message && <p>{message}</p>}
        <div className="confirm-buttons">
          {buttons.map(({ label, onClick, className }, i) => (
            <button key={label} className={className} onClick={onClick} autoFocus={i === 0}>
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
