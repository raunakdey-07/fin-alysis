/** A length of rule with its cursor in place: the product's one idea, small. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" fill="none">
      <rect width="32" height="32" rx="7" fill="var(--field-raised)" />
      <path d="M7 11v6M11.5 11v4M16 11v4M25 11v6" stroke="var(--field-quiet)" strokeWidth="2" strokeLinecap="round" />
      <path d="M20.5 6v20" stroke="var(--field-ink)" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}
