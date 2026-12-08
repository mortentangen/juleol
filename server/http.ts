import { createClient } from '@supabase/supabase-js';
export class HttpError extends Error {
    status: number;
    constructor(status: number, message: string) { super(message); this.status = status; }
}
export const privateJson = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
export const gatewayOidcToken = (request: Request) =>
    process.env.VERCEL === '1' ? request.headers.get('x-vercel-oidc-token') : null;
export function apiError(error: unknown): Response {
    // Never log profile content, provider payloads, or credentials.
    return privateJson({ error: error instanceof HttpError ? error.message : 'Tjenesten er utilgjengelig. Prøv igjen.' }, error instanceof HttpError ? error.status : 500);
}
export async function readBody(request: Request, maxLength = 12000): Promise<Record<string, unknown>> {
    const text = await request.text();
    if (text.length > maxLength) throw new HttpError(413, 'Forespørselen er for stor.');
    try {
        const body: unknown = JSON.parse(text);
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
        return body as Record<string, unknown>;
    } catch { throw new HttpError(400, 'Ugyldig forespørsel.'); }
}
export async function authenticate(request: Request) {
    const authorization = request.headers.get('authorization');
    if (!authorization?.startsWith('Bearer ') || authorization === 'Bearer local') throw new HttpError(401, 'Logg inn på nytt.');
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) throw new HttpError(503, 'Serverens innlogging er ikke konfigurert.');
    const client = createClient(url, key, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await client.auth.getUser(authorization.slice(7));
    if (error || !data.user) throw new HttpError(401, 'Logg inn på nytt.');
    return { client, user: data.user };
}
export function adminClient() {
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const key = process.env.SUPABASE_SECRET_KEY;
    if (!url || !key) throw new HttpError(503, 'Nissen er ikke konfigurert på serveren ennå.');
    return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
export const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
