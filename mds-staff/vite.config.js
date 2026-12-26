import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT_ENV_DIR = resolve(__dirname, '..')

// Portal → backend URL mapping
const PORTAL_URLS = {
  staff:  'https://staff.mdsystemtip.space',
  staff2: 'https://staff2.mdsystemtip.space',
  local:  'http://localhost:3001',
};

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ROOT_ENV_DIR, '');

  const DEV_PORTAL = env.VITE_STAFF_DEV_PORTAL || env.VITE_DEV_PORTAL || 'staff';
  // Explicit VITE_BACKEND_URL overrides the auto-derived URL
  const BACKEND_URL = env.VITE_STAFF_BACKEND_URL || env.VITE_BACKEND_URL || PORTAL_URLS[DEV_PORTAL] || PORTAL_URLS['staff'];
  const GOOGLE_CLIENT_ID = env.VITE_GOOGLE_CLIENT_ID || env.SHARED_GOOGLE_WEB_CLIENT_ID || '';
  const RECAPTCHA_SITE_KEY = env.VITE_RECAPTCHA_SITE_KEY || env.SHARED_RECAPTCHA_SITE_KEY || '';

  console.log(`🔗 Staff Portal — DEV_PORTAL=${DEV_PORTAL}  Backend proxy: ${BACKEND_URL}`);

  return {
    envDir: ROOT_ENV_DIR,
    define: {
      'import.meta.env.VITE_GOOGLE_CLIENT_ID': JSON.stringify(GOOGLE_CLIENT_ID),
      'import.meta.env.VITE_RECAPTCHA_SITE_KEY': JSON.stringify(RECAPTCHA_SITE_KEY),
    },
    resolve: {
      alias: {
        '@core': resolve(__dirname, 'src'),
      },
      dedupe: ['react', 'react-dom', 'react-dom/client', 'react-router-dom'],
    },
    plugins: [
      react({
        babel: {
          plugins: [['babel-plugin-react-compiler']],
        },
      }),
    ],
    server: {
      proxy: {
        // Socket.IO WebSocket proxy (must be first for proper WebSocket upgrade)
        '/socket.io': {
          target: BACKEND_URL,
          changeOrigin: true,
          secure: BACKEND_URL.startsWith('https'),  // Only use secure for HTTPS backends
          ws: true, // Enable WebSocket proxying
        },
        '/auth': {
          target: BACKEND_URL,
          changeOrigin: true,
          secure: BACKEND_URL.startsWith('https'),
          bypass: function(req) {
            // API calls always include an Authorization header; browser navigation does not.
            // Bypass for browser GET navigations so Vite serves index.html.
            if (req.method === 'GET' && !req.headers.authorization) {
              return '/index.html';
            }
          },
        },
        '/emr': {
          target: BACKEND_URL,
          changeOrigin: true,
          secure: BACKEND_URL.startsWith('https'),  // Only use secure for HTTPS backends
        },
        '/dashboard': {
          target: BACKEND_URL,
          changeOrigin: true,
          secure: BACKEND_URL.startsWith('https'),
          bypass: function(req) {
            // API calls always include an Authorization header; browser navigation does not.
            if (req.method === 'GET' && !req.headers.authorization) {
              return '/index.html';
            }
          },
        },
        '/medical-update': {
          target: BACKEND_URL,
          changeOrigin: true,
          secure: BACKEND_URL.startsWith('https'),  // Only use secure for HTTPS backends
        },
        '/profile-update': {
          target: BACKEND_URL,
          changeOrigin: true,
          secure: BACKEND_URL.startsWith('https'),  // Only use secure for HTTPS backends
        },
        '/engagement': { target: BACKEND_URL, changeOrigin: true, secure: BACKEND_URL.startsWith('https') },
        '/clinic-queue': { target: BACKEND_URL, changeOrigin: true, secure: BACKEND_URL.startsWith('https') },
        '/appointment': {
          target: BACKEND_URL,
          changeOrigin: true,
          secure: BACKEND_URL.startsWith('https'),
          bypass: function(req) {
            // API calls always include an Authorization header; browser navigation does not.
            if (req.method === 'GET' && !req.headers.authorization) {
              return '/index.html';
            }
          },
        },
        '/consultation': {
          target: BACKEND_URL,
          changeOrigin: true,
          secure: BACKEND_URL.startsWith('https'),  // Only use secure for HTTPS backends
        },
        '/profile': {
          target: BACKEND_URL,
          changeOrigin: true,
          secure: BACKEND_URL.startsWith('https'),  // Only use secure for HTTPS backends
        },
        '/media': {
          target: BACKEND_URL,
          changeOrigin: true,
          secure: BACKEND_URL.startsWith('https'),  // Only use secure for HTTPS backends
        },
        '/info': {
          target: BACKEND_URL,
          changeOrigin: true,
          secure: BACKEND_URL.startsWith('https'),  // Only use secure for HTTPS backends
        },
        '/medical-inventory': {
          target: BACKEND_URL,
          changeOrigin: true,
          secure: BACKEND_URL.startsWith('https'),  // Only use secure for HTTPS backends
        },
        '/admin': {
          target: BACKEND_URL,
          changeOrigin: true,
          secure: BACKEND_URL.startsWith('https'),  // Only use secure for HTTPS backends
        },
        '/healthchat': {
          target: BACKEND_URL,
          changeOrigin: true,
          secure: BACKEND_URL.startsWith('https'),  // Only use secure for HTTPS backends
        },
        '/schedules': { target: BACKEND_URL, changeOrigin: true, secure: BACKEND_URL.startsWith('https') },
        '/system-status': { target: BACKEND_URL, changeOrigin: true, secure: BACKEND_URL.startsWith('https') },
        '/documents': {
          target: BACKEND_URL,
          changeOrigin: true,
          secure: BACKEND_URL.startsWith('https'),
        },
        '/rolemanagement': {
          target: BACKEND_URL,
          changeOrigin: true,
          secure: BACKEND_URL.startsWith('https'),
        },
        '/staff': {
          target: BACKEND_URL,
          changeOrigin: true,
          secure: BACKEND_URL.startsWith('https'),
        },
        '/analytics': {
          target: BACKEND_URL,
          changeOrigin: true,
          secure: BACKEND_URL.startsWith('https'),
          bypass: function(req) {
            // Only bypass SPA navigation to the analytics page itself.
            // All analytics API endpoints (including /analytics/filter-options) must be proxied.
            const url = req.url || '';
            if (req.method === 'GET' && (url === '/analytics' || url === '/analytics/')) {
              return '/index.html';
            }
          },
        },
        '/announcement': {
          target: BACKEND_URL,
          changeOrigin: true,
          secure: BACKEND_URL.startsWith('https'),
          bypass: function(req) {
            // Only let React Router handle /announcements (the SPA page, plural).
            // API calls to /announcement (singular) must be proxied to the backend.
            if (req.method === 'GET' && req.url.startsWith('/announcements')) {
              return '/index.html';
            }
          },
        },
        '/settings': {
          target: BACKEND_URL,
          changeOrigin: true,
          secure: BACKEND_URL.startsWith('https'),
          bypass: function(req) {
            // API calls always include an Authorization header; browser navigation does not.
            // Bypass the proxy for browser GET navigations so Vite serves index.html
            // and React Router handles the /settings route client-side.
            if (req.method === 'GET' && !req.headers.authorization) {
              return '/index.html';
            }
          },
        },
      },
    }
  }
});
