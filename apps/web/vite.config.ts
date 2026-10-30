import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// `pnpm --filter @proov/web dev` serves the app on :5173 and forwards API calls to the local API.
// `pnpm --filter @proov/web build` writes dist/, which the API serves at http://localhost:3001.
const api = 'http://localhost:3001';
// The API accepts changes only from its own origin (apps/api/src/app.ts); requests forwarded from
// this dev server carry it, so the dashboard on :5173 can save. Local development only — the
// session cookie (SameSite=Lax) is still never sent on another site's POST.
const forward = { target: api, headers: { origin: api } };
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': forward, '/artifacts': api, '/share': api, '/bot': api } },
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: true },
});
