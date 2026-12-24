// All variants use the user's original artwork; no text recreation or stretching.
export function SorceriftBrand({
  compact = false,
  priority = false,
}: {
  compact?: boolean;
  priority?: boolean;
}) {
  const base = import.meta.env.BASE_URL;
  return (
    <img
      className={`sorcerift-brand${compact ? ' sorcerift-brand--compact' : ''}`}
      src={base + 'brand/sorcerift.webp'}
      srcSet={`${base}brand/sorcerift-small.webp 648w, ${base}brand/sorcerift.webp 1296w, ${base}brand/sorcerift-full.webp 2172w`}
      sizes={compact ? '144px' : '(max-width: 700px) calc(100vw - 64px), 540px'}
      width="1296"
      height="432"
      alt="SORCERIFT"
      decoding="async"
      fetchPriority={priority ? 'high' : 'auto'}
    />
  );
}
