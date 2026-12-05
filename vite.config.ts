import { defineConfig, loadEnv } from 'vite'
import { POST as commentary } from './api/commentary.ts'
import { POST as followup } from './api/profile-followup.ts'
import react from '@vitejs/plugin-react'
import { GET } from './api/vinmonopolet.ts'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  for (const name of [
    'SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SECRET_KEY',
    'VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY',
    'AI_PROVIDER', 'AI_GATEWAY_API_KEY', 'VERCEL_OIDC_TOKEN', 'AI_GATEWAY_PROFILE_MODEL',
    'OPENROUTER_API_KEY', 'OPENROUTER_PROFILE_MODEL',
  ]) {
    if (env[name] && !process.env[name]) process.env[name] = env[name];
  }
  return {
  plugins: [react(), {
    name: 'vinmonopolet-api',
    configureServer(server) {
      for (const [path, handler] of [['/api/commentary', commentary], ['/api/profile-followup', followup]] as const) {
        server.middlewares.use(path, async (req, res) => {
          if (req.method !== 'POST') { res.writeHead(405).end(); return; }
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(Buffer.from(chunk));
          const headers = new Headers();
          for (const [name, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(name, value);
          const response = await handler(new Request(new URL(req.url || '/', 'http://localhost'), { method: 'POST', headers, body: Buffer.concat(chunks) }));
          res.writeHead(response.status, Object.fromEntries(response.headers));
          res.end(Buffer.from(await response.arrayBuffer()));
        });
      }
      server.middlewares.use('/api/vinmonopolet', async (req, res) => {
        if (req.method !== 'GET') {
          res.writeHead(405).end()
          return
        }
        const response = await GET(new Request(new URL(req.url || '/', 'http://localhost')))
        res.writeHead(response.status, Object.fromEntries(response.headers))
        res.end(await response.text())
      })
    },
  }],
  };
})
