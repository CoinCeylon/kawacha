// Copies the compiled contract and witnesses next to the deploy script, so they
// resolve @midnight-ntwrk/compact-runtime from THIS folder's node_modules (one copy).
import { cpSync, rmSync } from 'node:fs';
for (const d of ['managed', 'src']) {
  rmSync(new URL(`./${d}`, import.meta.url), { recursive: true, force: true });
  cpSync(new URL(`../${d}`, import.meta.url), new URL(`./${d}`, import.meta.url), { recursive: true });
}
console.log('copied ../managed and ../src');
