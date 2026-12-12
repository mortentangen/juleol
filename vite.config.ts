import { defineConfig, loadEnv } from 'vite'
import { POST as commentary } from './api/commentary.ts'
import { POST as commentaryAudio } from './api/commentary-audio.ts'
import { POST as followup } from './api/profile-followup.ts'
import react from '@vitejs/plugin-react'
import { GET } from './api/vinmonopolet.ts'
import { followupProvider, generateCommentary } from './server/ai.ts'
import { apiError, HttpError, privateJson, readBody } from './server/http.ts'
import { localFollowup } from './server/localFollowup.ts'
import { getSpeechConfig, privateMp3, synthesizeCommentary } from './server/speech.ts'

const maxLocalBody = 64 * 1024;

async function localCommentary(request: Request): Promise<Response> {
  try {
    const { facts, profiles } = await readBody(request, maxLocalBody);
    if (!facts || typeof facts !== 'object' || Array.isArray(facts) || !Array.isArray(profiles)) {
      throw new HttpError(400, 'Ugyldige vurderinger eller profiler.');
    }
    return privateJson({ commentary: await generateCommentary({ facts, profiles }, null), speechEnabled: Boolean(getSpeechConfig()) });
  } catch (error) {
    return apiError(error);
  }
}

async function localCommentaryAudio(request: Request): Promise<Response> {
  try {
    const { commentary } = await readBody(request, maxLocalBody);
    if (typeof commentary !== 'string' || !commentary.trim()) {
      throw new HttpError(400, 'Ugyldig kommentar.');
    }
    return privateMp3(await synthesizeCommentary(commentary));
  } catch (error) {
    return apiError(error);
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  for (const name of [
    'SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SECRET_KEY',
    'VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY',
    'AI_PROVIDER', 'AI_FOLLOWUP_PROVIDER', 'AI_GATEWAY_API_KEY', 'VERCEL_OIDC_TOKEN', 'AI_GATEWAY_PROFILE_MODEL',
    'OPENROUTER_API_KEY', 'OPENROUTER_PROFILE_MODEL', 'OPENROUTER_COMMENTARY_MODEL', 'ELEVENLABS_VOICE_ID', 'SANTA_TTS_ENABLED',
  ]) {
    if (env[name] && !process.env[name]) process.env[name] = env[name];
  }
  const provider = followupProvider();
  const liveFollowups = provider === 'openrouter'
    ? Boolean(process.env.OPENROUTER_API_KEY)
    : Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN);
  return {
  define: { 'import.meta.env.LOCAL_LIVE_FOLLOWUPS': JSON.stringify(liveFollowups) },
  plugins: [react(), {
    name: 'vinmonopolet-api',
    configureServer(server) {
      const liveRoasts = (process.env.VITE_LOCAL_LIVE_ROASTS ?? env.VITE_LOCAL_LIVE_ROASTS) === '1';
      const routes = [
        ['/api/commentary-audio', commentaryAudio], ['/api/commentary', commentary], ['/api/profile-followup', followup],
        ...(liveRoasts ? [
          ['/api/local-commentary-audio', localCommentaryAudio, true] as const,
          ['/api/local-commentary', localCommentary, true] as const,
        ] : []),
        ...(liveFollowups ? [['/api/local-profile-followup', localFollowup, true] as const] : []),
      ] as const;
      for (const [path, handler, localOnly] of routes) {
        server.middlewares.use(path, async (req, res) => {
          if (req.method !== 'POST') { res.writeHead(405).end(); return; }
          if (localOnly) {
            const origin = req.headers.origin ?? '';
            const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '');
            if (!loopback || origin !== `http://${req.headers.host}` ||
                !/^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(origin) ||
                req.headers.authorization !== 'Bearer local') {
              res.writeHead(403).end();
              return;
            }
          }
          const chunks: Buffer[] = [];
          let size = 0;
          for await (const chunk of req.iterator({ destroyOnReturn: false })) {
            const buffer = Buffer.from(chunk);
            size += buffer.length;
            if (size > maxLocalBody) {
              res.writeHead(413).end();
              return;
            }
            chunks.push(buffer);
          }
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
