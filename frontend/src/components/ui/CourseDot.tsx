import { cn } from './cn'

/** The six course accents (CSS variables --color-course-1 to 6). */
export const COURSE_ACCENTS = [
  { dot: 'bg-course-1', border: 'border-l-course-1' },
  { dot: 'bg-course-2', border: 'border-l-course-2' },
  { dot: 'bg-course-3', border: 'border-l-course-3' },
  { dot: 'bg-course-4', border: 'border-l-course-4' },
  { dot: 'bg-course-5', border: 'border-l-course-5' },
  { dot: 'bg-course-6', border: 'border-l-course-6' },
] as const

/** The same course always gets the same accent: by id (1 to 6 map straight across), or by a hash of its code. */
export function courseAccent(course: number | string) {
  const n = typeof course === 'number' ? course - 1 : [...course].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7)
  return COURSE_ACCENTS[((n % 6) + 6) % 6]
}

/** A small coloured dot for a course, shown before its name. Decorative: the name next to it says which course. */
export function CourseDot({ course, className }: { course: number | string; className?: string }) {
  return <span className={cn('inline-block h-2.5 w-2.5 shrink-0 rounded-full', courseAccent(course).dot, className)} aria-hidden="true" />
}
