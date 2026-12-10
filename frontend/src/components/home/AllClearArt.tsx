/** A small decorative picture for "All clear": a calendar with a tick and the six course colours as confetti. */
export function AllClearArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 160 120" className={className} aria-hidden="true" focusable="false">
      <circle cx="80" cy="64" r="48" className="fill-brand-50" />
      <rect x="46" y="34" width="68" height="60" rx="10" className="fill-white stroke-brand-200" strokeWidth="2" />
      <rect x="46" y="34" width="68" height="16" rx="8" className="fill-brand-100" />
      <rect x="58" y="28" width="5" height="12" rx="2.5" className="fill-brand-400" />
      <rect x="97" y="28" width="5" height="12" rx="2.5" className="fill-brand-400" />
      <circle cx="80" cy="72" r="15" className="fill-ok" />
      <path d="M73 72.5l5 5 9.5-10" fill="none" stroke="white" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="30" cy="40" r="4" className="fill-course-1" />
      <circle cx="132" cy="30" r="3.5" className="fill-course-2" />
      <rect x="128" y="78" width="7" height="7" rx="1.5" transform="rotate(20 131 81)" className="fill-course-3" />
      <circle cx="24" cy="86" r="3" className="fill-course-4" />
      <rect x="36" y="104" width="6" height="6" rx="1.5" transform="rotate(-15 39 107)" className="fill-course-5" />
      <circle cx="122" cy="106" r="3.5" className="fill-course-6" />
    </svg>
  )
}
