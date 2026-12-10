// Plain-language guard: no technical or system word may reach the screen.
//
// Scans every user-visible string in src/ (the same scanner as `npm run jargon`) for the banned words in
// scripts/jargon_lib.ts. Allowed places, which may keep technical words:
//   - the AI usage page (pages/LlmUsagePage.tsx and its helper lib/llm.ts), which is frozen;
//   - the "How the AI made these" sections in components/howAiMade/, which must each explain themselves with a HelpTip.
// To fix a failure, use the plain word from src/lib/wording.ts.
import { describe, expect, it } from 'vitest'
import { extractStrings, findBanned } from '../../scripts/jargon_lib'
import { ACTION, ACTOR, CHECK, CHECK_GROUP, GLOSSARY, PROBLEM_STATUS, RISK, SHORTFALL, THING, W, plain } from '../lib/wording'

const files = import.meta.glob(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}'], {
  query: '?raw', import: 'default', eager: true,
}) as Record<string, string>

const rel = (p: string) => p.replace(/^\.\.\//, '')
const FROZEN = ['pages/LlmUsagePage.tsx', 'lib/llm.ts']
const HOW_AI = (p: string) => p.startsWith('components/howAiMade/')
// Exact strings that are names, not jargon: the menu group "Plan" (routes.tsx).
const ALLOWED_TEXT = new Set(['Plan'])

describe('plain language', () => {
  it('scans the app', () => {
    expect(Object.keys(files).length).toBeGreaterThan(50)
  })

  it('shows no technical word outside the allowed places', () => {
    const hits: string[] = []
    for (const [path, src] of Object.entries(files)) {
      const p = rel(path)
      if (FROZEN.includes(p) || HOW_AI(p)) continue
      for (const s of extractStrings(src)) {
        if (ALLOWED_TEXT.has(s.text)) continue
        const words = findBanned(s.text)
        if (words.length) hits.push(`${p}:${s.line}  [${words.join(', ')}]  ${s.text}`)
      }
    }
    expect(hits, `Use the plain words from lib/wording.ts:\n${hits.join('\n')}`).toEqual([])
  })

  it('explains every "How the AI made these" section with a HelpTip', () => {
    const sections = Object.entries(files).filter(([p]) => HOW_AI(rel(p)) && p.endsWith('.tsx'))
    expect(sections.length).toBeGreaterThan(0)
    for (const [p, src] of sections) expect(src, rel(p)).toMatch(/<HelpTip\b/)
  })

  it('uses no technical word in the dictionary itself', () => {
    const values = [
      ...Object.values(W), ...Object.values(RISK), ...Object.values(PROBLEM_STATUS),
      ...Object.values(SHORTFALL).flatMap((v) => [v.label, v.help]),
      ...GLOSSARY.flatMap((g) => [g.term, g.meaning]),
      ...Object.values(ACTOR), ...Object.values(ACTION), ...Object.values(THING).flat(),
      ...Object.values(CHECK), ...Object.values(CHECK_GROUP),
    ]
    const bad = values.filter((v) => findBanned(v).length)
    expect(bad).toEqual([])
  })

  it('rewrites leftover technical words in text from the server', () => {
    const t = plain('Solver vs constraint checker: 3 enrollments, burden 1.4, forecast 20, LLM tokens per alert. Three plans; plan approved, one rejected.')
    expect(findBanned(t)).toEqual([])
    expect(t).toContain('Scheduler vs rule check')
  })
})

describe('plain() on AI-written text', () => {
  it('reads naturally', () => {
    expect(plain('First Aid is forecast to reach 168.')).toBe('First Aid is expected to reach 168.')
    expect(plain('Same gain as plan 1 but only 18 changes.')).toBe('Same gain as option 1 but only 18 changes.')
    expect(plain('Plan 2 is fairer.')).toBe('Option 2 is fairer.')
    expect(plain('The forecast is 168 against a target of 260.')).toBe('The expected total is 168 against a target of 260.')
  })
})
