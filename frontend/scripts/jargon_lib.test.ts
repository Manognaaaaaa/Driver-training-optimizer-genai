import { describe, expect, it } from 'vitest'
import { extractStrings, findTerms, looksLikeCode, stripComments } from './jargon_lib.ts'

describe('findTerms', () => {
  it('matches whole words only', () => {
    expect(findTerms('Sim today')).toEqual(['sim'])
    expect(findTerms('Simulation is similar')).toEqual([])
    expect(findTerms('Respect the spec')).toEqual(['spec'])
    expect(findTerms('special offers')).toEqual([])
  })

  it('counts plurals and spellings', () => {
    expect(findTerms('Two strategies')).toEqual(['strategy'])
    expect(findTerms('Enrolment created')).toEqual(['enrollment'])
    expect(findTerms('LLMs and tokens')).toEqual(['token', 'LLM'])
    expect(findTerms('48-hour lead time')).toEqual(['lead time'])
  })

  it('keeps p_hit and CP-SAT whole', () => {
    expect(findTerms('p_hit 0.4')).toEqual(['p_hit'])
    expect(findTerms('my_p_hit')).toEqual([])
    expect(findTerms('Solved by CP-SAT')).toEqual(['CP-SAT'])
    expect(findTerms('Round 1 and round 2')).toEqual(['round 1', 'round 2'])
  })
})

describe('extractStrings', () => {
  it('finds JSX text, props and toasts, not classes, imports or keys', () => {
    const src = [
      "import { x } from '../lib/api'",
      'export function A() {',
      "  toast('Solver finished')",
      "  const k = ['alerts', id]",
      '  return (',
      '    <Card title="Strategy specs" className="flex items-center gap-2">',
      '      <p>The sim clock</p>',
      '      {n} drivers <b>ok</b>',
      '    </Card>',
      '  )',
      '}',
    ].join('\n')
    const texts = extractStrings(src).map((f) => [f.line, f.text])
    expect(texts).toContainEqual([3, 'Solver finished'])
    expect(texts).toContainEqual([6, 'Strategy specs'])
    expect(texts).toContainEqual([7, 'The sim clock'])
    expect(texts).toContainEqual([8, 'drivers'])
    expect(texts.map((t) => t[1])).not.toContain('flex items-center gap-2')
    expect(texts.map((t) => t[1])).not.toContain('alerts')
    expect(texts.map((t) => t[1])).not.toContain('../lib/api')
  })

  it('does not read a generic call as JSX text', () => {
    const src = 'const r = apiGet<Run>(`/api/planner/runs/${id}`, signal)'
    expect(extractStrings(src).map((f) => f.text)).toEqual([])
  })

  it('skips comments but keeps line numbers', () => {
    const src = '// The solver\n/* LLM\n spec */\nconst a = "Hello LLM"'
    expect(stripComments(src).split('\n')).toHaveLength(4)
    expect(extractStrings(src)).toEqual([{ line: 4, text: 'Hello LLM', kind: 'string' }])
  })

  it('treats Tailwind lists and paths as code', () => {
    expect(looksLikeCode('rounded-md px-2 text-sm')).toBe(true)
    expect(looksLikeCode('/api/alerts')).toBe(true)
    expect(looksLikeCode('Lead time')).toBe(false)
  })
})
