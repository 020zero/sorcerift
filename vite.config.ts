import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode, command }) => {
  // Deployed clients must use their own origin, never a developer's API override.
  if (command === 'build' && loadEnv(mode, process.cwd(), 'VITE_').VITE_ONLINE_URL)
    throw new Error(
      'Remove VITE_ONLINE_URL before building: deployed multiplayer must use the same origin.',
    );
  return {
    plugins: [react()],
    base: './',
    build: { outDir: mode === 'staging' ? 'dist-staging' : 'dist' },
    server: { proxy: { '/api': { target: 'http://127.0.0.1:8787', ws: true } } },
    preview: { proxy: { '/api': { target: 'http://127.0.0.1:8787', ws: true } } },
  };
});
