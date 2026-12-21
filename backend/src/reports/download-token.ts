import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

const SECRET = process.env.DOWNLOAD_SIGNING_SECRET || randomBytes(32).toString('hex');

/** Short-lived signed links so reports can be downloaded from chat links / <a href>. */
export function signDownload(reportId: string, clientId: string, ttlSeconds = 3600): string {
  const payload = Buffer.from(JSON.stringify({ r: reportId, c: clientId, e: Math.floor(Date.now() / 1000) + ttlSeconds })).toString('base64url');
  const sig = createHmac('sha256', SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyDownload(token: string, reportId: string): { clientId: string } | null {
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = createHmac('sha256', SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString()) as { r: string; c: string; e: number };
    if (data.r !== reportId || data.e < Date.now() / 1000) return null;
    return { clientId: data.c };
  } catch {
    return null;
  }
}
