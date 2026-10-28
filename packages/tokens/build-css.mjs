// Build the token stylesheet to dist/tokens.css. Runs in `pnpm build`.
import { writeFileSync, mkdirSync } from 'node:fs';
import { toStylesheet } from './dist/index.js';

mkdirSync(new URL('./dist', import.meta.url), { recursive: true });
writeFileSync(new URL('./dist/tokens.css', import.meta.url), toStylesheet());
console.log('wrote dist/tokens.css');
