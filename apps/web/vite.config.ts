import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// `pnpm --filter @proov/web dev` serves the app on :5173 and forwards API calls to the local API.
// `pnpm --filter @proov/web build` writes dist/, which the API serves at http://localhost:3001.
const api = 'http://localhost:3001';
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': api, '/artifacts': api, '/share': api, '/bot': api } },
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: true },
});
