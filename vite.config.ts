import { defineConfig } from 'vite';

export default defineConfig(async ({ command }) => ({
  base: '/',
  // `npm run dev` and `npm run preview` also serve multiplayer rooms (relay/dev.ts), so two
  // browser windows are two players. A production build never loads it.
  plugins: command === 'serve' ? [(await import('./relay/dev')).multiplayerDevRelay()] : [],
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
}));
