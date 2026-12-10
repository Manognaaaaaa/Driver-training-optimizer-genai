import { useEffect, useRef, useState } from 'react'

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

/**
 * Counts from 0 up to `target` once, the first time a number appears (about 0.7 s). Later changes jump straight
 * to the new value, so live updates never replay the animation. No animation for reduced motion.
 */
export function useCountUp(target: number, duration = 700): number {
  const played = useRef(false)
  const [value, setValue] = useState(() => (prefersReducedMotion() ? target : 0))

  useEffect(() => {
    if (played.current || prefersReducedMotion() || !Number.isFinite(target)) {
      setValue(target)
      return
    }
    const start = performance.now()
    let frame = 0
    const tick = (now: number) => {
      const t = Math.min((now - start) / duration, 1)
      setValue(target * (1 - (1 - t) ** 3))     // ease out
      if (t < 1) frame = requestAnimationFrame(tick)
      else played.current = true          // only a finished run counts (React may start effects twice)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target, duration])

  return value
}
