import { type NextRequest } from 'next/server';
import { createClient } from '@/utils/supabase/middleware';

export function middleware(request: NextRequest) {
  return createClient(request);
}

export const config = {
  // Skip static assets and API routes (API routes use the server-only key, not cookies).
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api/).*)'],
};
