// Guard for the frontend redesign: the LLM usage page must not change, not even by accident.
//
// If you changed one of these files ON PURPOSE, update its hash below. Get the new hash with (PowerShell, in frontend/):
//   node -e "const c=require('crypto'),f=require('fs');console.log(c.createHash('sha256').update(f.readFileSync('src/pages/LlmUsagePage.tsx','utf8').replace(/\r\n/g,'\n')).digest('hex'))"
//
// Line endings are normalised to LF first, so a Windows checkout (CRLF) gives the same hash.
// Files are read with Vite's ?raw import and hashed with Web Crypto, so the app needs no Node types.
// Not covered: the shared components/ui pieces the page renders (Card, Table, Badge...). Every page uses those.
import { describe, expect, it } from 'vitest'
import llmData from '../lib/llm.ts?raw'
import llmPage from '../pages/LlmUsagePage.tsx?raw'

const FROZEN: { file: string; text: string; hash: string }[] = [
  { file: 'pages/LlmUsagePage.tsx', text: llmPage, hash: 'fcc8bebc113420e9ffc04875e5a685f3106734051cb9af6b3e623f4108e1208c' },
  // the data hooks only that page uses
  { file: 'lib/llm.ts', text: llmData, hash: 'fd7240e1eecee17e157a54bfec5080bf9525deab6b929c7f09061c8de10d9bc6' },
]

async function sha256(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text.replace(/\r\n/g, '\n')))
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

describe('LLM usage page is frozen', () => {
  for (const { file, text, hash } of FROZEN) {
    it(`${file} is unchanged`, async () => {
      expect(await sha256(text), `${file} changed. The redesign must not touch the LLM usage page. ` +
        'If you changed it on purpose, update its hash in src/guards/llmUsageFrozen.test.ts.').toBe(hash)
    })
  }
})
