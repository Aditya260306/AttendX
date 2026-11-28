// Initials in a soft blue circle (BSIPL avatar).
export function Avatar({ name = '', size = 24 }) {
  const text = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
  return (
    <span className="shrink-0 rounded-full bg-brand-subtle text-link font-semibold flex items-center justify-center select-none"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}>{text}</span>
  );
}
