import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// VITE_BASE_PATH = "/<nom-du-depot>/" pour GitHub Pages (renseigné par le workflow).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const base = env.VITE_BASE_PATH || '/';
  return {
    base,
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'prompt', // la mise à jour est proposée après la partie en cours
        includeAssets: ['favicon.png', 'logo-grs.png', 'icons/apple-touch-icon.png'],
        manifest: {
          name: 'LUDO ARENA',
          short_name: 'Ludo Arena',
          description: 'Ludo multijoueur en temps réel — GRS',
          lang: 'fr',
          start_url: base,
          scope: base,
          display: 'standalone',
          orientation: 'portrait',
          background_color: '#0F172A',
          theme_color: '#0F172A',
          icons: [
            { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          navigateFallback: `${base}index.html`,
          globPatterns: ['**/*.{js,css,html,png,svg,webp,woff2}'],
          // Les données Supabase ne sont jamais servies depuis le cache.
          // Sons et musiques : mis en cache à la première écoute (fonctionnent ensuite hors ligne).
          runtimeCaching: [{
            urlPattern: ({ url }) => url.pathname.includes('/audio/'),
            handler: 'CacheFirst',
            options: { cacheName: 'ludo-audio-v1', expiration: { maxEntries: 40 } },
          }],
        },
      }),
    ],
    build: { target: 'es2020', sourcemap: false, chunkSizeWarningLimit: 900 },
  };
});
