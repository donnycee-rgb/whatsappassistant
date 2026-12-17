import { createTestApp, errorCode, resetDb, signIn, WEB_ORIGIN, ApiClient, type TestApp } from '../helpers/harness';
import { loadConfig } from '../../src/config/env';

let app: TestApp;
let config: ReturnType<typeof loadConfig>;

beforeAll(async () => {
  app = await createTestApp();
  config = loadConfig();
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await resetDb(app.prisma);
  app.sms.clear();
});

function wrongCodeFor(code: string): string {
  return code === '000000' ? '111111' : '000000';
}

describe('transport hardening', () => {
  it('serves liveness with the full security header set and a request id', async () => {
    const res = await app.client().get<{ status: string }>('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(res.headers.get('x-request-id')).toMatch(/^[A-Za-z0-9-]{8,}$/);
    expect(res.headers.get('x-powered-by')).toBeNull();
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('permissions-policy')).toContain('geolocation=()');
    expect(res.headers.get('permissions-policy')).toContain('camera=()');
    expect(res.headers.get('permissions-policy')).toContain('microphone=()');
    expect(res.headers.get('strict-transport-security')).toBeNull();
  });

  it('answers the readiness probe', async () => {
    const res = await app.client().get<{ status: string }>('/api/v1/health/ready');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('serves lookup tables from the database', async () => {
    const res = await app.client().get<{
      counties: { id: string; code: number }[];
      occupations: { id: string }[];
      organisationTypes: { id: string }[];
      reportReasons: { id: string }[];
      statusPresets: { id: string }[];
    }>('/api/v1/lookups');
    expect(res.status).toBe(200);
    expect(res.body.counties).toHaveLength(47);
    expect(res.body.occupations.length).toBeGreaterThan(10);
    expect(res.body.organisationTypes.length).toBeGreaterThan(0);
    expect(res.body.reportReasons.length).toBeGreaterThan(0);
    expect(res.body.statusPresets.length).toBeGreaterThan(0);
  });

  it('grants CORS only to configured web origins with credentials', async () => {
    const allowed = await fetch(`${app.baseUrl}/api/v1/auth/me`, {
      method: 'OPTIONS',
      headers: { Origin: WEB_ORIGIN, 'Access-Control-Request-Method': 'GET' },
    });
    expect(allowed.headers.get('access-control-allow-origin')).toBe(WEB_ORIGIN);
    expect(allowed.headers.get('access-control-allow-credentials')).toBe('true');

    const foreign = await fetch(`${app.baseUrl}/api/v1/auth/me`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' },
    });
    expect(foreign.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('gives every response a distinct request id and never leaks stack traces in errors', async () => {
    const client = app.client();
    const first = await client.get('/api/v1/auth/me');
    const second = await client.get('/api/v1/auth/me');
    expect(first.status).toBe(401);
    expect(errorCode(first.body)).toBe('AUTH_REQUIRED');
    const id = first.headers.get('x-request-id');
    expect(id).toBeTruthy();
    expect((first.body as { error: { requestId: string } }).error.requestId).toBe(id);
    expect(first.headers.get('x-request-id')).not.toBe(second.headers.get('x-request-id'));
    expect(first.text).not.toMatch(/at \w+ \(|node_modules|prisma/i);
  });

  it('rejects oversized JSON bodies with 413', async () => {
    const client = app.client();
    await client.get('/api/v1/auth/csrf');
    const res = await client.post('/api/v1/auth/request-otp', {
      phone: '+254712300001',
      padding: 'x'.repeat(70_000),
    });
    expect(res.status).toBe(413);
    expect(errorCode(res.body)).toBe('PAYLOAD_TOO_LARGE');
  });
});

describe('CSRF protection on state-changing requests', () => {
  it('rejects a POST with no CSRF header before authentication runs', async () => {
    const res = await app.client().post('/api/v1/auth/request-otp', { phone: '+254712300001' }, { csrf: false });
    expect(res.status).toBe(403);
    expect(errorCode(res.body)).toBe('CSRF_FAILED');
  });

  it('rejects a foreign Origin header even with a valid token pair', async () => {
    const client = app.client();
    await client.get('/api/v1/auth/csrf');
    const res = await client.post(
      '/api/v1/auth/request-otp',
      { phone: '+254712300001' },
      { origin: 'https://evil.example' },
    );
    expect(res.status).toBe(403);
    expect(errorCode(res.body)).toBe('CSRF_FAILED');
  });

  it('rejects a missing Origin header', async () => {
    const client = app.client();
    await client.get('/api/v1/auth/csrf');
    const res = await client.post('/api/v1/auth/request-otp', { phone: '+254712300001' }, { origin: null });
    expect(res.status).toBe(403);
    expect(errorCode(res.body)).toBe('CSRF_FAILED');
  });

  it('rejects a mismatched header/cookie token pair', async () => {
    const client = app.client();
    await client.get('/api/v1/auth/csrf');
    const res = await client.post(
      '/api/v1/auth/request-otp',
      { phone: '+254712300001' },
      { csrfToken: '0'.repeat(43) },
    );
    expect(res.status).toBe(403);
    expect(errorCode(res.body)).toBe('CSRF_FAILED');
  });

  it('returns 401 (not 403) for an unauthenticated state-changing request that passes CSRF', async () => {
    const res = await app.client().post('/api/v1/me/blocks', { handle: 'someone' });
    expect(res.status).toBe(401);
    expect(errorCode(res.body)).toBe('AUTH_REQUIRED');
  });
});

describe('OTP request', () => {
  it('validates the phone number and rejects unknown fields', async () => {
    const client = app.client();
    const invalid = await client.post('/api/v1/auth/request-otp', { phone: '12345' });
    expect(invalid.status).toBe(400);
    expect(errorCode(invalid.body)).toBe('VALIDATION_ERROR');

    const unknown = await client.post('/api/v1/auth/request-otp', {
      phone: '+254712300001',
      role: 'ADMIN',
    });
    expect(unknown.status).toBe(400);
    expect(errorCode(unknown.body)).toBe('VALIDATION_ERROR');
  });

  it('responds identically whether or not the phone is registered and never echoes secrets', async () => {
    const existing = app.client();
    const { userId } = await signIn(existing, app.sms, '+254712300001');
    expect(userId).toBeTruthy();

    const registered = await existing.post<{ ok: boolean }>('/api/v1/auth/request-otp', {
      phone: '+254712300001',
    });
    const fresh = await app.client().post<{ ok: boolean }>('/api/v1/auth/request-otp', {
      phone: '+254712300009',
    });
    expect(registered.status).toBe(200);
    expect(fresh.status).toBe(200);
    expect(registered.body).toEqual({ ok: true });
    expect(fresh.body).toEqual({ ok: true });
    expect(registered.text).not.toContain('254712300001');
    expect(registered.setCookies.join(';')).not.toContain('sid=');
  });

  it('normalizes local Kenyan formats to E.164 before storing and sending', async () => {
    const client = app.client();
    const res = await client.post('/api/v1/auth/request-otp', { phone: '0712 300 002' });
    expect(res.status).toBe(200);
    expect(app.sms.last('+254712300002')).toMatch(/^\d{6}$/);
    const stored = await app.prisma.otpChallenge.findMany();
    expect(stored).toHaveLength(1);
    expect(stored[0]?.phone).toBe('+254712300002');
  });

  it('invalidates the previous challenge when a new code is requested', async () => {
    const client = app.client();
    await client.post('/api/v1/auth/request-otp', { phone: '+254712300003' });
    const first = app.sms.last('+254712300003');
    await client.post('/api/v1/auth/request-otp', { phone: '+254712300003' });
    const second = app.sms.last('+254712300003');
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();

    const active = await app.prisma.otpChallenge.findMany({
      where: { phone: '+254712300003', consumedAt: null },
    });
    expect(active).toHaveLength(1);

    const withFirst = await client.post('/api/v1/auth/verify-otp', {
      phone: '+254712300003',
      code: wrongCodeFor(first ?? ''),
    });
    expect(withFirst.status).toBe(400);
  });
});

describe('OTP verification', () => {
  it('validates the code format', async () => {
    const res = await app.client().post('/api/v1/auth/verify-otp', {
      phone: '+254712300001',
      code: '12ab56',
    });
    expect(res.status).toBe(400);
    expect(errorCode(res.body)).toBe('VALIDATION_ERROR');
  });

  it('rejects a wrong code, then accepts the correct one exactly once', async () => {
    const client = app.client();
    await client.post('/api/v1/auth/request-otp', { phone: '+254712300004' });
    const code = app.sms.last('+254712300004') ?? '';

    const wrong = await client.post('/api/v1/auth/verify-otp', {
      phone: '+254712300004',
      code: wrongCodeFor(code),
    });
    expect(wrong.status).toBe(400);
    expect(errorCode(wrong.body)).toBe('OTP_INVALID');
    expect(client.cookie('sid')).toBeUndefined();

    const ok = await client.post<{ user: { id: string; phone: string }; csrfToken: string }>(
      '/api/v1/auth/verify-otp',
      { phone: '+254712300004', code },
    );
    expect(ok.status).toBe(200);
    expect(ok.body.user.phone).toBe('+254712300004');
    expect(ok.body.csrfToken.length).toBeGreaterThanOrEqual(32);
    expect(ok.body.csrfToken).toBe(client.cookie('csrf'));
    expect(client.cookie('sid')).toBeTruthy();

    const replay = await app.client().post('/api/v1/auth/verify-otp', {
      phone: '+254712300004',
      code,
    });
    expect(replay.status).toBe(400);
    expect(errorCode(replay.body)).toBe('OTP_INVALID');
  });

  it('stores only the HMAC hash of the code, never the plaintext', async () => {
    const client = app.client();
    await client.post('/api/v1/auth/request-otp', { phone: '+254712300005' });
    const code = app.sms.last('+254712300005') ?? '';
    const rows = await app.prisma.otpChallenge.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0]?.codeHash).not.toBe(code);
    expect(rows[0]?.codeHash).not.toContain(code);
    expect(JSON.stringify(rows)).not.toContain(code);
  });

  it('sets the code expiry from configuration', async () => {
    const client = app.client();
    const before = Date.now();
    await client.post('/api/v1/auth/request-otp', { phone: '+254712300006' });
    const row = await app.prisma.otpChallenge.findFirstOrThrow();
    const ttlMs = row.expiresAt.getTime() - before;
    expect(ttlMs).toBeGreaterThanOrEqual(config.otp.ttlSeconds * 1000 - 2000);
    expect(ttlMs).toBeLessThanOrEqual(config.otp.ttlSeconds * 1000 + 5000);
  });

  it('rejects an expired code without consuming the account', async () => {
    const client = app.client();
    await client.post('/api/v1/auth/request-otp', { phone: '+254712300007' });
    const code = app.sms.last('+254712300007') ?? '';
    await app.prisma.otpChallenge.updateMany({
      where: { phone: '+254712300007' },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const res = await client.post('/api/v1/auth/verify-otp', { phone: '+254712300007', code });
    expect(res.status).toBe(400);
    expect(errorCode(res.body)).toBe('OTP_EXPIRED');
    expect(await app.prisma.user.count()).toBe(0);
  });

  it('locks the challenge after the configured maximum number of attempts', async () => {
    const client = app.client();
    await client.post('/api/v1/auth/request-otp', { phone: '+254712300008' });
    const code = app.sms.last('+254712300008') ?? '';
    const wrong = wrongCodeFor(code);
    const max = config.otp.maxAttempts;

    for (let attempt = 1; attempt < max; attempt += 1) {
      const res = await client.post('/api/v1/auth/verify-otp', { phone: '+254712300008', code: wrong });
      expect(res.status).toBe(400);
      expect(errorCode(res.body)).toBe('OTP_INVALID');
    }
    const locked = await client.post('/api/v1/auth/verify-otp', { phone: '+254712300008', code: wrong });
    expect(locked.status).toBe(400);
    expect(errorCode(locked.body)).toBe('OTP_ATTEMPTS_EXCEEDED');

    // Even the correct code is refused once the attempt budget is spent.
    const evenCorrect = await client.post('/api/v1/auth/verify-otp', { phone: '+254712300008', code });
    expect(evenCorrect.status).toBe(400);
    expect(errorCode(evenCorrect.body)).toBe('OTP_ATTEMPTS_EXCEEDED');

    const row = await app.prisma.otpChallenge.findFirstOrThrow({ where: { phone: '+254712300008' } });
    expect(row.attempts).toBe(max);
    expect(row.consumedAt).toBeNull();
    expect(await app.prisma.user.count()).toBe(0);
  });

  it('records consent and audit at sign-up, and audits AUTH_LOGIN on later sign-ins', async () => {
    const first = app.client();
    const { userId } = await signIn(first, app.sms, '+254712300010');
    const consents = await app.prisma.consentRecord.findMany({ where: { userId } });
    expect(consents).toHaveLength(1);
    expect(consents[0]?.policyVersion).toBe(config.policyVersion);
    expect(await app.prisma.user.findUniqueOrThrow({ where: { id: userId } })).toMatchObject({
      phone: '+254712300010',
      role: 'USER',
    });

    const second = app.client();
    await signIn(second, app.sms, '+254712300010');
    expect(await app.prisma.user.count()).toBe(1);
    expect(await app.prisma.consentRecord.count()).toBe(1);
    const actions = await app.prisma.auditLog.findMany({ where: { actorId: userId }, orderBy: { id: 'asc' } });
    expect(actions.map((entry) => entry.action)).toEqual(['AUTH_SIGNUP', 'AUTH_LOGIN']);
  });
});

describe('sessions and cookies', () => {
  async function signInCapturing(phone: string): Promise<{ client: ApiClient; verify: Awaited<ReturnType<ApiClient['request']>> }> {
    const client = app.client();
    await client.post('/api/v1/auth/request-otp', { phone });
    const code = app.sms.last(phone) ?? '';
    const verify = await client.post('/api/v1/auth/verify-otp', { phone, code });
    return { client, verify };
  }

  it('issues an HttpOnly, SameSite=Lax session cookie and a readable CSRF cookie, never the raw token at rest', async () => {
    const { client, verify } = await signInCapturing('+254712300011');
    expect(verify.status).toBe(200);
    const sid = verify.setCookies.find((raw) => raw.startsWith('sid='));
    const csrf = verify.setCookies.find((raw) => raw.startsWith('csrf='));
    expect(sid).toBeDefined();
    expect(sid?.toLowerCase()).toContain('httponly');
    expect(sid?.toLowerCase()).toContain('samesite=lax');
    expect(sid?.toLowerCase()).toContain('path=/');
    expect(csrf).toBeDefined();
    expect(csrf?.toLowerCase()).not.toContain('httponly');
    expect(csrf?.toLowerCase()).toContain('samesite=lax');

    const sessionToken = client.cookie('sid') ?? '';
    expect(sessionToken.length).toBeGreaterThanOrEqual(32);
    const rows = await app.prisma.session.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.tokenHash).not.toBe(sessionToken);
    expect(JSON.stringify(rows)).not.toContain(sessionToken);
  });

  it('never accepts an unauthenticated /auth/me request', async () => {
    const res = await app.client().get('/api/v1/auth/me');
    expect(res.status).toBe(401);
    expect(errorCode(res.body)).toBe('AUTH_REQUIRED');
  });

  it('signs out server-side: replaying the old cookie after logout is rejected', async () => {
    const { client } = await signInCapturing('+254712300012');
    const oldCookie = client.cookie('sid') ?? '';
    expect(oldCookie).toBeTruthy();

    const me = await client.get<{ user: { id: string; phone: string } }>('/api/v1/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.phone).toBe('+254712300012');

    const logout = await client.post('/api/v1/auth/logout');
    expect(logout.status).toBe(200);
    expect(client.cookie('sid')).toBeUndefined();

    const replay = await fetch(`${app.baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: `sid=${oldCookie}` },
    });
    expect(replay.status).toBe(401);
    const session = await app.prisma.session.findFirstOrThrow();
    expect(session.revokedAt).not.toBeNull();
  });

  it('lists sessions, lets the owner revoke one device, and blocks revoking another user\'s session', async () => {
    const phone = '+254712300013';
    const { client: deviceA } = await signInCapturing(phone);
    const { client: deviceB } = await signInCapturing(phone);

    const list = await deviceA.get<{ items: { id: string; current: boolean }[] }>('/api/v1/auth/sessions');
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(2);
    expect(list.body.items.filter((item) => item.current)).toHaveLength(1);
    const other = list.body.items.find((item) => !item.current);
    expect(other).toBeDefined();
    const current = list.body.items.find((item) => item.current);

    // Another user cannot revoke a session they do not own.
    const stranger = app.client();
    await signIn(stranger, app.sms, '+254712300014');
    const idor = await stranger.delete(`/api/v1/auth/sessions/${other?.id}`);
    expect(idor.status).toBe(404);
    expect(errorCode(idor.body)).toBe('SESSION_NOT_FOUND');

    const revoked = await deviceA.delete(`/api/v1/auth/sessions/${other?.id}`);
    expect(revoked.status).toBe(200);
    const deviceBMe = await deviceB.get('/api/v1/auth/me');
    expect(deviceBMe.status).toBe(401);

    // Revoking the current session clears the cookie too.
    const selfRevoke = await deviceA.delete(`/api/v1/auth/sessions/${current?.id}`);
    expect(selfRevoke.status).toBe(200);
    expect((await deviceA.get('/api/v1/auth/me')).status).toBe(401);
  });

  it('signs out of every device at once', async () => {
    const phone = '+254712300015';
    const { client: deviceA } = await signInCapturing(phone);
    const { client: deviceB } = await signInCapturing(phone);
    const { client: deviceC } = await signInCapturing(phone);

    const res = await deviceA.post('/api/v1/auth/logout-all');
    expect(res.status).toBe(200);
    expect((await deviceA.get('/api/v1/auth/me')).status).toBe(401);
    expect((await deviceB.get('/api/v1/auth/me')).status).toBe(401);
    expect((await deviceC.get('/api/v1/auth/me')).status).toBe(401);
    const active = await app.prisma.session.count({
      where: { user: { phone }, revokedAt: null },
    });
    expect(active).toBe(0);
  });

  it('rejects a session past its absolute expiry and one past the idle timeout', async () => {
    const { client } = await signInCapturing('+254712300016');
    expect((await client.get('/api/v1/auth/me')).status).toBe(200);

    await app.prisma.session.updateMany({ data: { lastSeenAt: new Date(Date.now() - config.session.idleTimeoutSeconds * 1000 - 5000) } });
    expect((await client.get('/api/v1/auth/me')).status).toBe(401);

    const { client: second } = await signInCapturing('+254712300016');
    await app.prisma.session.updateMany({
      where: { revokedAt: null },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect((await second.get('/api/v1/auth/me')).status).toBe(401);
  });
});

describe('safe logging and audit metadata', () => {
  it('never writes full phone numbers or OTP codes into audit metadata or logs tables', async () => {
    const client = app.client();
    const phone = '+254712300017';
    const { code } = await signIn(client, app.sms, phone);
    await client.post('/api/v1/auth/logout');

    const audit = await app.prisma.$queryRaw<{ action: string; metadata: string | null }[]>`
      SELECT action, metadata::text AS metadata FROM audit_logs
    `;
    expect(audit.length).toBeGreaterThan(0);
    const serialized = JSON.stringify(audit);
    expect(serialized).not.toContain(phone);
    expect(serialized).not.toContain('254712300017');
    expect(serialized).not.toContain(code);
    // Only the expected action names and harmless metadata keys are present.
    expect(audit.map((row) => row.action)).toEqual(
      expect.arrayContaining(['AUTH_SIGNUP', 'AUTH_LOGOUT']),
    );

    const rawPhoneHits = await app.prisma.$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS count FROM audit_logs WHERE metadata::text ~ '\\+?2547[0-9]{8}'
    `;
    expect(rawPhoneHits[0]?.count).toBe(0);
  });
});
