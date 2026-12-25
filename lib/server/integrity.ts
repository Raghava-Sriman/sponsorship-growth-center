import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// The browser holds the chat history and sends it back, so it is signed: history the server did not produce is ignored.
const local = randomBytes(32).toString('hex'); // fallback when no server secret exists (local runs)
const secret = () => process.env.CHAT_SIGNING_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || local;

export const signContents = (contents: unknown) => createHmac('sha256', secret()).update(JSON.stringify(contents ?? [])).digest('hex');

export function verifyContents<T>(contents: unknown, sig: unknown): T[] {
  if (!Array.isArray(contents) || contents.length === 0 || typeof sig !== 'string') return [];
  const a = Buffer.from(sig);
  const b = Buffer.from(signContents(contents));
  return a.length === b.length && timingSafeEqual(a, b) ? (contents as T[]) : [];
}

// Rate-limit key for an address: hashed, so no IP is stored.
export const ipKey = (ip: string) => 'ip-' + createHash('sha256').update(secret() + ip).digest('hex').slice(0, 32);
