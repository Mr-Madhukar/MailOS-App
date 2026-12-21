/**
 * Generic skeleton loader for list views (inbox, queue, calendar).
 * Shows `count` pulsing rows while data is loading.
 */
export function SkeletonList({ count = 8 }: Readonly<{ count?: number }>) {
  return (
    <div>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="mailos-skeleton-row">
          <span className="mailos-skeleton mailos-skeleton-avatar" />
          <span className="mailos-skeleton-lines">
            <span className="mailos-skeleton mailos-skeleton-line-medium" />
            <span className="mailos-skeleton mailos-skeleton-line-short" />
          </span>
          <span className="mailos-skeleton mailos-skeleton-date" />
        </div>
      ))}
    </div>
  );
}
