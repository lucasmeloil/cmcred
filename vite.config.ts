import fs from 'fs';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Gera dist/admin/index.html e dist/consultor/index.html com manifest-admin.webmanifest estático no <head>
// Garante que Safari iOS e Chrome Android leiam start_url="/admin" antes mesmo do JS rodar
function adminPwaEntryPlugin() {
  return {
    name: 'cmcred-admin-pwa-entry',
    closeBundle() {
      const distDir = path.resolve(__dirname, 'dist');
      const baseHtmlPath = path.join(distDir, 'index.html');
      if (!fs.existsSync(baseHtmlPath)) return;

      const baseHtml = fs.readFileSync(baseHtmlPath, 'utf-8');
      const adminHtml = baseHtml
        .replace('/manifest.webmanifest?v=4', '/manifest-admin.webmanifest?v=4')
        .replace('content="CM Cred"', 'content="CM Cred Admin"');

      for (const routeDir of ['admin', 'consultor']) {
        const targetDir = path.join(distDir, routeDir);
        fs.mkdirSync(targetDir, { recursive: true });
        fs.writeFileSync(path.join(targetDir, 'index.html'), adminHtml, 'utf-8');
      }
    }
  };
}

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
        // Allow /admin route to work in dev
        historyApiFallback: true,
      },
      plugins: [react(), adminPwaEntryPlugin()],
      define: {
        'process.env.API_KEY': JSON.stringify(env.GEMINI_API_KEY),
        'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY),
        'process.env.VITE_SUPABASE_URL': JSON.stringify(env.VITE_SUPABASE_URL),
        'process.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(env.VITE_SUPABASE_PUBLISHABLE_KEY),
        'process.env.VITE_SUPABASE_SERVICE_ROLE_KEY': JSON.stringify(env.VITE_SUPABASE_SERVICE_ROLE_KEY),
      },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      },
      build: {
        sourcemap: false, // Bloqueia extração de código-fonte via DevTools / F12
        minify: 'esbuild',
        chunkSizeWarningLimit: 1500,
        rollupOptions: {
          output: {
            manualChunks: {
              ui: ['lucide-react', 'recharts'],
              supabase: ['@supabase/supabase-js'],
            }
          }
        }
      }
    };
});
