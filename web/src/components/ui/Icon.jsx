// BSIPL rounded duotone icons, exported from the Figma file (Icons page, 20 px grid).
// The outline follows the text colour (currentColor); the soft fill stays BSIPL blue unless
// `--icon-fill` is set by a parent (e.g. white on a blue button).
const RAW = import.meta.glob('../../assets/icons/*.svg', { query: '?raw', import: 'default', eager: true });

const ICONS = {};
for (const [path, svg] of Object.entries(RAW)) {
  const name = path.split('/').pop().replace('.svg', '');
  ICONS[name] = svg
    .replace(/<svg[^>]*>/, '<svg width="100%" height="100%" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">')
    .replace(/stroke="#1E1E1E"/gi, 'stroke="currentColor"')
    .replace(/fill="#1E1E1E"/gi, 'fill="currentColor"')
    .replace(/fill="#0D99FF"/gi, 'fill="var(--icon-fill, #0D99FF)"')
    .replace(/ id="[^"]*"/g, '');
}

export const ICON_NAMES = Object.keys(ICONS);

/**
 * <Icon name="home" size={20} />
 * Names match the Figma icon page: home, calendar-check, customers, device, rupee, settings, …
 */
export function Icon({ name, size = 20, className = '', title }) {
  const svg = ICONS[name];
  if (!svg && import.meta.env.DEV) console.warn(`Unknown icon "${name}"`);
  return (
    <span
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      className={`inline-block shrink-0 ${className}`}
      style={{ width: size, height: size }}
      dangerouslySetInnerHTML={{ __html: svg || '' }}
    />
  );
}
