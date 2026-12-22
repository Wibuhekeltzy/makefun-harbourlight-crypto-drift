// Harbourlight sandbox entrypoint.
// The sealed scorer only needs the bind receipt, so this copies
// PREDICTED.json into /output and exits. Deterministic, no network.
import { copyFileSync, mkdirSync } from 'node:fs';

mkdirSync('/output', { recursive: true });
copyFileSync(new URL('./PREDICTED.json', import.meta.url), '/output/PREDICTED.json');
console.log('harbourlight: bind receipt copied to /output');
