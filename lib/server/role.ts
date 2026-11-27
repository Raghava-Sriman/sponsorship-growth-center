import 'server-only';
import { cookies } from 'next/headers';

// Demo role switcher (no auth): the chosen role lives in a cookie. 'head' = sponsorship head (sees everyone);
// an owner id (T01…) = that owner, who sees only their own deals, tasks and deadlines.
export const ROLE_COOKIE = 'sgc_role';

export async function getRole(): Promise<{ role: 'head' | 'owner'; ownerId: string | null }> {
  const v = (await cookies()).get(ROLE_COOKIE)?.value ?? 'head';
  return /^T\d{2}$/.test(v) ? { role: 'owner', ownerId: v } : { role: 'head', ownerId: null };
}
