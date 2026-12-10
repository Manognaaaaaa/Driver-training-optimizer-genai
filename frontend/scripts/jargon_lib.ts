// Pure helpers for scripts/jargon_scan.ts: pull user-visible strings out of a .tsx/.ts file and find
// technical words in them. No TypeScript compiler API (TypeScript 7 does not ship one), so this is a
// small hand-written scanner. It aims to catch every visible string; a few code strings slip through.

export interface Term { term: string; pattern: RegExp }

const B = '(?<![A-Za-z0-9_])'   // start of a word (underscore counts as a letter, so p_hit stays whole)
const E = '(?![A-Za-z0-9_])'    // end of a word

function term(name: string, body: string): Term {
  return { term: name, pattern: new RegExp(`${B}(?:${body})${E}`, 'i') }
}

/** The words a manager should not have to know. Plurals count. */
export const TERMS: Term[] = [
  term('shortfall', 'shortfalls?'),
  term('p_hit', 'p_hit'),
  term('spec', 'specs?'),
  term('strategy', 'strateg(?:y|ies)'),
  term('lever', 'levers?'),
  term('solver', 'solvers?'),
  term('pareto', 'pareto'),
  term('token', 'tokens?'),
  term('burden', 'burdens?'),
  term('disparity', 'disparit(?:y|ies)'),
  term('enrollment', 'enrol(?:l)?ments?'),
  term('treatment', 'treatments?'),
  term('control', '(?<!demo\\s)controls?'),
  term('grounding', 'grounding'),
  term('nonce', 'nonces?'),
  term('round 1', 'round\\s*1'),
  term('round 2', 'round\\s*2'),
  term('EWMA', 'ewma'),
  term('lead time', 'lead[\\s-]time'),
  term('entity', 'entit(?:y|ies)'),
  term('payload', 'payloads?'),
  term('schema', 'schemas?'),
  term('API', 'apis?'),
  term('sim', 'sim'),
  term('CP-SAT', 'cp-sat'),
  term('LLM', 'llms?'),
]

/**
 * Words banned from the screen since UI-2 (checked by src/guards/plainLanguage.test.ts): the TERMS above plus the
 * system words that wording.ts replaces. "Demo controls" is the page's name, so it is allowed; so is "Plan" as the name of a menu group (see the test).
 */
export const BANNED: Term[] = [
  ...TERMS,
  term('alert', 'alerts?'),
  term('disruption', 'disruptions?'),
  term('forecast', 'forecast(?:s|ed|ing)?'),
  term('master data', 'master\\s+data'),
  term('audit log', 'audit\\s+log'),
  term('simulation', 'simulat(?:e|ed|es|ing|ion|ions|or|ors)'),
  term('checker', 'checkers?'),
  term('high risk', '(?:high|medium)\\s+risk'),
  // wording.ts: plan -> option, approve -> use this option, reject -> not this one
  term('plan', 'plans?'),
  term('approve', 'approv(?:e|ed|es|ing|al|als)'),
  term('reject', 'reject(?:s|ed|ing|ion|ions)?'),
]

/** The banned words found in one string. */
export function findBanned(text: string): string[] {
  return BANNED.filter((t) => t.pattern.test(text)).map((t) => t.term)
}

/** The terms found in one string, in TERMS order. */
export function findTerms(text: string): string[] {
  return TERMS.filter((t) => t.pattern.test(text)).map((t) => t.term)
}

export interface Found { line: number; text: string; kind: 'jsx' | 'string' }

/** Replace comments with spaces (keeping line breaks and offsets), leaving strings alone. */
export function stripComments(src: string): string {
  let out = ''
  let i = 0
  let quote: string | null = null
  while (i < src.length) {
    const c = src[i]
    const next = src[i + 1]
    if (quote) {
      out += c
      if (c === '\\') { out += next ?? ''; i += 2; continue }
      if (c === quote) quote = null
      i++
    } else if (c === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n') { out += ' '; i++ }
    } else if (c === '/' && next === '*') {
      out += '  '; i += 2
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) { out += src[i] === '\n' ? '\n' : ' '; i++ }
      out += '  '; i += 2
    } else {
      if (c === '"' || c === "'" || c === '`') quote = c
      out += c
      i++
    }
  }
  return out
}

const lineAt = (src: string, offset: number) => src.slice(0, offset).split('\n').length

/** A string that is probably a Tailwind class list, a path, a key or an import, not text for a person. */
export function looksLikeCode(s: string): boolean {
  const t = s.trim()
  if (!/[A-Za-z]/.test(t)) return true
  if (/^(\/|\.\/|\.\.\/|https?:|@)/.test(t)) return true                    // paths, URLs, packages
  if (!/\s/.test(t) && !/^[A-Z]/.test(t)) return true                       // one lowercase word: a key or id
  const tokens = t.split(/\s+/)
  // Tailwind: every token lowercase with dashes or colons, at least one dash, e.g. "flex items-center"
  if (tokens.every((w) => /^[a-z0-9:\-[\]/.!%#()_&>*]+$/.test(w)) && tokens.some((w) => /-|:/.test(w))) return true
  return false
}

/** User-visible strings: JSX text between tags, and string or template literals that read like text. */
export function extractStrings(source: string): Found[] {
  const src = stripComments(source)
  const found: Found[] = []
  const importLine = /^\s*(import|export\s+\*|export\s+\{[^}]*\}\s+from)\b/

  // 1. string and template literals
  const lit = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g
  const literalSpans: [number, number][] = []
  for (const m of src.matchAll(lit)) {
    literalSpans.push([m.index, m.index + m[0].length])
    const raw = m[1] ?? m[2] ?? (m[3] ?? '').replace(/\$\{[^}]*\}/g, '…')
    const lineNo = lineAt(src, m.index)
    const lineText = src.split('\n')[lineNo - 1]
    if (importLine.test(lineText)) continue
    if (looksLikeCode(raw)) continue
    found.push({ line: lineNo, text: raw.replace(/\s+/g, ' ').trim(), kind: 'string' })
  }

  // 2. JSX text: runs between a closing ">" (not "=>") and the next "<" or "{", or after "}" up to "<".
  const inLiteral = (pos: number) => literalSpans.some(([a, b]) => pos >= a && pos < b)
  const jsx = /(?<![=-])>([^<>{}]+?)(?=[<{])|\}([^<>{}]+?)(?=<\/?[A-Za-z])/g
  for (const m of src.matchAll(jsx)) {
    const raw = (m[1] ?? m[2]).replace(/\s+/g, ' ').trim()
    if (!raw || !/[A-Za-z]{2}/.test(raw)) continue
    if (inLiteral(m.index)) continue
    if (/[;=`]|&&|\|\||=>|\breturn\b|\bconst\b|\bfunction\b|^\(['"]/.test(raw)) continue   // code, not text
    const start = m.index + m[0].indexOf(raw.split(' ')[0])
    found.push({ line: lineAt(src, start), text: raw, kind: 'jsx' })
  }
  return found.sort((a, b) => a.line - b.line)
}
