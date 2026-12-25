import 'server-only';
import { rpc } from './db';

// Hourly counter in the database (visitor_take). Returns 0 if the counter cannot be read: a broken counter must not stop the demo.
export async function take(key: string): Promise<number> {
  try {
    const r = await rpc('visitor_take', { p_sid: key });
    const x = r[0] as unknown;
    return Number(typeof x === 'object' && x ? Object.values(x as object)[0] : x) || 0;
  } catch { return 0; }
}
