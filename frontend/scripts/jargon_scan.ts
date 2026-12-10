// Lists every user-visible string in src/ that contains a technical word, for the UI audit.
//
//   cd frontend
//   npm run jargon                                   # -> docs/ui_jargon_before.md
//   npm run jargon -- ui_jargon_after.md             # -> docs/ui_jargon_after.md
//
// Skips tests and the LLM usage page (pages/LlmUsagePage.tsx), which the redesign does not touch.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { extractStrings, findTerms, TERMS } from './jargon_lib.ts'

const here = dirname(fileURLToPath(import.meta.url))
const srcDir = resolve(here, '..', 'src')
const outName = process.argv[2] ?? 'ui_jargon_before.md'
const outPath = resolve(here, '..', '..', 'docs', outName)
const EXCLUDE = new Set(['pages/LlmUsagePage.tsx'])

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    if (e.isDirectory()) return walk(p)
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) && !e.name.endsWith('.d.ts') ? [p] : []
  })
}

interface Hit { file: string; line: number; terms: string[]; text: string }
const hits: Hit[] = []
const files = walk(srcDir).map((p) => relative(srcDir, p).replace(/\\/g, '/')).filter((f) => !EXCLUDE.has(f)).sort()
for (const file of files) {
  for (const s of extractStrings(readFileSync(join(srcDir, file), 'utf8'))) {
    const terms = findTerms(s.text)
    if (terms.length) hits.push({ file, line: s.line, terms, text: s.text })
  }
}

const byTerm = new Map<string, number>()
const byFile = new Map<string, number>()
for (const h of hits) {
  for (const t of h.terms) byTerm.set(t, (byTerm.get(t) ?? 0) + 1)
  byFile.set(h.file, (byFile.get(h.file) ?? 0) + 1)
}

const cell = (s: string) => s.replace(/\|/g, '\\|').slice(0, 160) + (s.length > 160 ? '…' : '')
const lines = [
  `# UI jargon scan (${outName.replace(/\.md$/, '')})`,
  '',
  'Every user-visible string in `frontend/src/` (JSX text, labels, titles, placeholders, toasts and text built in `lib/`) that contains a technical word.',
  'Made by `npm run jargon` (`frontend/scripts/jargon_scan.ts`). Tests and the LLM usage page are not scanned.',
  'A few rows may be code strings (log keys, CSS) that the scanner could not tell from text; they are kept rather than risk missing real text.',
  '',
  `**${hits.length} strings** in **${byFile.size} files** across ${files.length} scanned files.`,
  '',
  '## By word',
  '',
  '| Word | Strings |',
  '|---|---:|',
  ...TERMS.map((t) => t.term).filter((t) => byTerm.has(t)).sort((a, b) => byTerm.get(b)! - byTerm.get(a)!).map((t) => `| ${t} | ${byTerm.get(t)} |`),
  '',
  `Not found: ${TERMS.map((t) => t.term).filter((t) => !byTerm.has(t)).join(', ') || 'none'}.`,
  '',
  '## By file',
  '',
  '| File | Strings |',
  '|---|---:|',
  ...[...byFile].sort((a, b) => b[1] - a[1]).map(([f, n]) => `| ${f} | ${n} |`),
  '',
  '## Every string',
  '',
  '| File | Line | Words | String |',
  '|---|---:|---|---|',
  ...hits.map((h) => `| ${h.file} | ${h.line} | ${h.terms.join(', ')} | ${cell(h.text)} |`),
  '',
]
writeFileSync(outPath, lines.join('\n'))
console.log(`${hits.length} strings in ${byFile.size} files -> ${outPath}`)
