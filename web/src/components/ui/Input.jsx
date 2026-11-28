export function Field({ label, children }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[12.5px] font-medium text-ink-secondary">{label}</span>
      {children}
    </label>
  );
}

export function Input({ className = '', ...props }) {
  return (
    <input
      className={`h-10 px-3.5 rounded-control border border-[var(--color-hairline-strong)] bg-transparent text-[14px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-sage transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${className}`}
      {...props}
    />
  );
}

export function Textarea({ className = '', ...props }) {
  return (
    <textarea
      className={`px-3.5 py-2.5 rounded-control border border-[var(--color-hairline-strong)] bg-transparent text-[14px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-sage transition-colors resize-none ${className}`}
      {...props}
    />
  );
}
