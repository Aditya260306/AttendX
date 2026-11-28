export function Field({ label, hint, children }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-body font-medium text-text-secondary">{label}</span>
      {children}
      {hint && <span className="text-caption text-text-tertiary">{hint}</span>}
    </label>
  );
}

const BASE = 'rounded-control border border-border-strong bg-surface text-body text-text placeholder:text-text-tertiary focus:outline-none focus:border-brand focus:ring-1 focus:ring-brand transition-colors disabled:bg-input disabled:text-text-disabled disabled:cursor-not-allowed';

export function Input({ className = '', ...props }) {
  return <input className={`h-8 px-2.5 ${BASE} ${className}`} {...props} />;
}

export function Textarea({ className = '', ...props }) {
  return <textarea className={`px-2.5 py-2 resize-none ${BASE} ${className}`} {...props} />;
}

export function Select({ className = '', children, ...props }) {
  return <select className={`h-8 px-2 ${BASE} ${className}`} {...props}>{children}</select>;
}
