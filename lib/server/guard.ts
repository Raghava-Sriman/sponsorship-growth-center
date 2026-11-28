// Pure helpers for the free-tier guardrails (no server imports, so the unit tests can load them directly).

export const VISITOR_HOURLY_LIMIT = 20;

export const normaliseQuestion = (t: string) => t.toLowerCase().replace(/\[app note:[^\]]*\]/g, '').replace(/\s+/g, ' ').replace(/[?.!,;:'"]+/g, '').trim();

// A follow-up depends on the conversation ("and by value?", "create tasks for them"); a standalone question does not.
export function isFollowUp(q: string): boolean {
  const n = normaliseQuestion(q);
  if (n.split(' ').length <= 3) return true;
  return /^(and|what about|how about|also|then|same|those|them|that|it|this)\b/.test(n) || /\b(them|those|these|that one|it)\b/.test(n);
}

// Cache key parts: standalone questions ignore the conversation (so they hit the cache from any history, e.g. the tour or a
// suggested question); follow-ups include the previous user question they depend on.
export function cacheKeyParts(message: string, priorUserQuestions: string[], day: string, version: number | null, forced: string | null) {
  const prior = isFollowUp(message) ? priorUserQuestions.slice(-1).map(normaliseQuestion) : [];
  return { q: normaliseQuestion(message), prior, day, version, forced };
}

export function visitorLimitNote(n: number): string | null {
  return n > VISITOR_HOURLY_LIMIT
    ? `You have asked ${VISITOR_HOURLY_LIMIT} AI questions this hour, the per-visitor limit that keeps the free AI quota available for everyone. This answer shows the data only; suggested and repeated questions still get full answers from the cache.`
    : null;
}
