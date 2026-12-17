import { loadConfig } from '../../src/config/env';
import { AppError } from '../../src/common/errors';
import { CryptoService } from '../../src/infra/crypto.service';
import type { AuditService } from '../../src/infra/audit.service';
import type { PrismaService } from '../../src/infra/prisma.service';
import type { SmsProvider } from '../../src/infra/sms/sms.provider';
import { AuthService, type ClientMeta } from '../../src/modules/auth/auth.service';

interface FakeChallenge {
  id: string;
  phone: string;
  codeHash: string;
  attempts: number;
  expiresAt: Date;
  consumedAt: Date | null;
  createdAt: Date;
  ipHash: string | null;
}

interface FakeUser {
  id: string;
  phone: string;
  role: 'USER';
  phoneVerifiedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  deletionScheduledAt: Date | null;
}

interface FakeAuditEntry {
  action: string;
  actorId?: string | null;
  metadata?: Record<string, unknown>;
}

const META: ClientMeta = { ipHash: 'ip-hash-test', userAgent: 'jest' };

function asAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  throw error;
}

async function expectAppError(promise: Promise<unknown>, code: string): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    const appError = asAppError(error);
    expect(appError.code).toBe(code);
    return appError;
  }
  throw new Error(`Expected AppError(${code}) but the call succeeded`);
}

function createOtpHarness() {
  const config = loadConfig();
  const crypto = new CryptoService(config);
  let sequence = 0;
  const nextId = (prefix: string): string => `${prefix}-${++sequence}`;

  const state = {
    challenges: [] as FakeChallenge[],
    users: [] as FakeUser[],
    consents: [] as { userId: string; policyVersion: string; consentedAt: Date; ipHash: string }[],
    sessions: [] as { id: string; userId: string; tokenHash: string; expiresAt: Date }[],
    audit: [] as FakeAuditEntry[],
    hasProfile: false,
  };

  const sent: { phone: string; code: string }[] = [];

  const prismaFake = {
    otpChallenge: {
      updateMany: async (
        args:
          | { where: { phone: string; consumedAt: null; expiresAt: { gt: Date } }; data: { consumedAt: Date } }
          | { where: { id: string; consumedAt: null }; data: { consumedAt: Date } },
      ) => {
        let count = 0;
        for (const challenge of state.challenges) {
          if (challenge.consumedAt !== null) continue;
          const matchById = 'id' in args.where && challenge.id === args.where.id;
          const matchByPhone =
            'phone' in args.where &&
            challenge.phone === args.where.phone &&
            challenge.expiresAt > args.where.expiresAt.gt;
          if (matchById || matchByPhone) {
            challenge.consumedAt = args.data.consumedAt;
            count += 1;
          }
        }
        return { count };
      },
      create: async (args: {
        data: { phone: string; codeHash: string; expiresAt: Date; ipHash: string };
      }): Promise<FakeChallenge> => {
        const challenge: FakeChallenge = {
          id: nextId('otp'),
          phone: args.data.phone,
          codeHash: args.data.codeHash,
          attempts: 0,
          expiresAt: args.data.expiresAt,
          consumedAt: null,
          createdAt: new Date(),
          ipHash: args.data.ipHash,
        };
        state.challenges.push(challenge);
        return challenge;
      },
      findFirst: async (args: {
        where: { phone: string; consumedAt: null };
        orderBy: { createdAt: 'desc' };
      }): Promise<FakeChallenge | null> => {
        const matches = state.challenges
          .filter((challenge) => challenge.phone === args.where.phone && challenge.consumedAt === null)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return matches[0] ?? null;
      },
      update: async (args: {
        where: { id: string };
        data: { attempts?: { increment: number }; consumedAt?: Date };
      }): Promise<FakeChallenge> => {
        const challenge = state.challenges.find((item) => item.id === args.where.id);
        if (!challenge) throw new Error('challenge not found');
        if (args.data.attempts) challenge.attempts += args.data.attempts.increment;
        if (args.data.consumedAt) challenge.consumedAt = args.data.consumedAt;
        return challenge;
      },
    },
    session: {
      create: async (args: {
        data: { userId: string; tokenHash: string; expiresAt: Date };
      }): Promise<{ id: string; userId: string; tokenHash: string; expiresAt: Date }> => {
        const session = { id: nextId('sess'), ...args.data };
        state.sessions.push(session);
        return session;
      },
    },
    user: {
      findUnique: async (args: { where: { phone?: string; id?: string } }): Promise<FakeUser | null> => {
        return (
          state.users.find(
            (user) =>
              (args.where.phone !== undefined && user.phone === args.where.phone) ||
              (args.where.id !== undefined && user.id === args.where.id),
          ) ?? null
        );
      },
      create: async (args: {
        data: { phone: string; phoneVerifiedAt: Date };
      }): Promise<FakeUser> => {
        const timestamp = new Date();
        const user: FakeUser = {
          id: nextId('user'),
          phone: args.data.phone,
          role: 'USER',
          phoneVerifiedAt: args.data.phoneVerifiedAt,
          createdAt: timestamp,
          updatedAt: timestamp,
          deletedAt: null,
          deletionScheduledAt: null,
        };
        state.users.push(user);
        return user;
      },
      update: async (args: {
        where: { id: string };
        data: Partial<Pick<FakeUser, 'phoneVerifiedAt' | 'deletedAt' | 'deletionScheduledAt'>>;
      }): Promise<FakeUser> => {
        const user = state.users.find((item) => item.id === args.where.id);
        if (!user) throw new Error('user not found');
        Object.assign(user, args.data, { updatedAt: new Date() });
        return user;
      },
    },
    profile: {
      findUnique: async (): Promise<{ id: string } | null> =>
        state.hasProfile ? { id: 'profile-1' } : null,
    },
    consentRecord: {
      create: async (args: {
        data: { userId: string; policyVersion: string; consentedAt: Date; ipHash: string };
      }): Promise<{ id: string }> => {
        state.consents.push(args.data);
        return { id: nextId('consent') };
      },
    },
    $transaction: async (arg: unknown): Promise<unknown> => {
      if (typeof arg === 'function') {
        const callback = arg as (tx: unknown) => Promise<unknown>;
        return callback(prismaFake);
      }
      return Promise.all(arg as Promise<unknown>[]);
    },
  };

  const prisma = prismaFake as unknown as PrismaService;
  const audit = {
    log: async (entry: FakeAuditEntry): Promise<void> => {
      state.audit.push(entry);
    },
  } as unknown as AuditService;
  const sms: SmsProvider = {
    name: 'capture',
    sendOtp: async (phone: string, code: string): Promise<void> => {
      sent.push({ phone, code });
    },
  };

  const service = new AuthService(prisma, crypto, audit, config, sms);

  function seedUser(overrides: Partial<FakeUser> & { phone: string }): FakeUser {
    const timestamp = new Date();
    const user: FakeUser = {
      id: nextId('user'),
      role: 'USER',
      phoneVerifiedAt: timestamp,
      createdAt: timestamp,
      updatedAt: timestamp,
      deletedAt: null,
      deletionScheduledAt: null,
      ...overrides,
    };
    state.users.push(user);
    return user;
  }

  function seedChallenge(overrides: Partial<FakeChallenge> & { phone: string; code: string }): FakeChallenge {
    const { code, ...rest } = overrides;
    const challenge: FakeChallenge = {
      id: nextId('otp'),
      codeHash: crypto.hashOtpCode(overrides.phone, code),
      attempts: 0,
      expiresAt: new Date(Date.now() + config.otp.ttlSeconds * 1000),
      consumedAt: null,
      createdAt: new Date(),
      ipHash: META.ipHash,
      ...rest,
    };
    state.challenges.push(challenge);
    return challenge;
  }

  return { config, crypto, state, sent, service, seedUser, seedChallenge };
}

describe('OTP crypto primitives', () => {
  const config = loadConfig();
  const crypto = new CryptoService(config);

  it('generates six-digit codes from the CSPRNG', () => {
    for (let index = 0; index < 100; index += 1) {
      expect(crypto.generateOtpCode()).toMatch(/^\d{6}$/);
    }
  });

  it('hashes codes with HMAC bound to phone and code, never storing the plaintext', () => {
    const hash = crypto.hashOtpCode('+254712345678', '123456');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(crypto.hashOtpCode('+254712345678', '123456'));
    expect(hash).not.toBe(crypto.hashOtpCode('+254712345678', '654321'));
    expect(hash).not.toBe(crypto.hashOtpCode('+254712345679', '123456'));
    expect(hash).not.toContain('123456');
    expect(crypto.safeEqualHex(hash, crypto.hashOtpCode('+254712345678', '123456'))).toBe(true);
    expect(crypto.safeEqualHex(hash, crypto.hashOtpCode('+254712345678', '000000'))).toBe(false);
    expect(crypto.safeEqualHex(hash, '')).toBe(false);
  });
});

describe('AuthService OTP request', () => {
  it('stores only an HMAC hash, with a 5 minute expiry, and sends the plaintext by SMS', async () => {
    const harness = createOtpHarness();
    const before = Date.now();
    await harness.service.requestOtp('+254712345678', META);
    const after = Date.now();

    expect(harness.sent).toHaveLength(1);
    const message = harness.sent[0];
    expect(message?.phone).toBe('+254712345678');
    expect(message?.code).toMatch(/^\d{6}$/);

    expect(harness.state.challenges).toHaveLength(1);
    const challenge = harness.state.challenges[0];
    expect(challenge?.phone).toBe('+254712345678');
    expect(challenge?.codeHash).toBe(
      harness.crypto.hashOtpCode('+254712345678', message?.code ?? ''),
    );
    expect(challenge?.codeHash).not.toBe(message?.code);
    expect(challenge?.attempts).toBe(0);
    expect(challenge?.consumedAt).toBeNull();
    expect(challenge?.expiresAt.getTime()).toBeGreaterThanOrEqual(
      before + harness.config.otp.ttlSeconds * 1000,
    );
    expect(challenge?.expiresAt.getTime()).toBeLessThanOrEqual(
      after + harness.config.otp.ttlSeconds * 1000,
    );
    expect(JSON.stringify(harness.state.challenges)).not.toContain(String(message?.code));
  });

  it('invalidates earlier active challenges when a new code is requested', async () => {
    const harness = createOtpHarness();
    await harness.service.requestOtp('+254712345677', META);
    await harness.service.requestOtp('+254712345677', META);
    const active = harness.state.challenges.filter(
      (challenge) => challenge.consumedAt === null,
    );
    expect(harness.state.challenges).toHaveLength(2);
    expect(active).toHaveLength(1);
    expect(active[0]?.codeHash).toBe(
      harness.crypto.hashOtpCode('+254712345677', harness.sent[1]?.code ?? ''),
    );
  });
});

describe('AuthService OTP verification', () => {
  const PHONE = '+254712345678';
  const CODE = '482913';

  it('rejects a missing challenge with OTP_INVALID', async () => {
    const harness = createOtpHarness();
    await expectAppError(harness.service.verifyOtp(PHONE, CODE, META), 'OTP_INVALID');
  });

  it('rejects an expired challenge with OTP_EXPIRED and does not consume it', async () => {
    const harness = createOtpHarness();
    const challenge = harness.seedChallenge({
      phone: PHONE,
      code: CODE,
      expiresAt: new Date(Date.now() - 1000),
    });
    await expectAppError(harness.service.verifyOtp(PHONE, CODE, META), 'OTP_EXPIRED');
    expect(challenge.consumedAt).toBeNull();
    expect(harness.state.users).toHaveLength(0);
  });

  it('increments attempts on a wrong code and locks after the maximum', async () => {
    const harness = createOtpHarness();
    const maxAttempts = harness.config.otp.maxAttempts;
    const challenge = harness.seedChallenge({ phone: PHONE, code: CODE });

    for (let attempt = 1; attempt < maxAttempts; attempt += 1) {
      await expectAppError(harness.service.verifyOtp(PHONE, '000000', META), 'OTP_INVALID');
      expect(challenge.attempts).toBe(attempt);
    }
    await expectAppError(
      harness.service.verifyOtp(PHONE, '000000', META),
      'OTP_ATTEMPTS_EXCEEDED',
    );
    expect(challenge.attempts).toBe(maxAttempts);

    // Even the correct code is refused once attempts are exhausted.
    await expectAppError(
      harness.service.verifyOtp(PHONE, CODE, META),
      'OTP_ATTEMPTS_EXCEEDED',
    );
    expect(challenge.consumedAt).toBeNull();
    expect(harness.state.users).toHaveLength(0);
  });

  it('signs up a new account, records consent, and makes the code single-use', async () => {
    const harness = createOtpHarness();
    harness.seedChallenge({ phone: PHONE, code: CODE });

    const result = await harness.service.verifyOtp(PHONE, CODE, META);
    expect(result.user.phone).toBe(PHONE);
    expect(result.user.role).toBe('USER');
    expect(result.user.phoneVerified).toBe(true);
    expect(result.hasProfile).toBe(false);
    expect(result.restoredFromDeletion).toBe(false);
    expect(result.csrfToken.length).toBeGreaterThanOrEqual(32);
    expect(result.session.sessionToken.length).toBeGreaterThanOrEqual(32);
    expect(result.session.csrfToken).toBe(result.csrfToken);

    expect(harness.state.users).toHaveLength(1);
    expect(harness.state.users[0]?.phoneVerifiedAt).not.toBeNull();
    expect(harness.state.consents).toHaveLength(1);
    expect(harness.state.consents[0]).toMatchObject({
      userId: result.user.id,
      policyVersion: harness.config.policyVersion,
      ipHash: META.ipHash,
    });
    expect(harness.state.sessions).toHaveLength(1);
    expect(harness.state.sessions[0]?.tokenHash).not.toContain(result.session.sessionToken);

    expect(harness.state.audit.map((entry) => entry.action)).toEqual(['AUTH_SIGNUP']);

    // The same code cannot be used again.
    await expectAppError(harness.service.verifyOtp(PHONE, CODE, META), 'OTP_INVALID');
    expect(harness.state.users).toHaveLength(1);
    expect(harness.state.sessions).toHaveLength(1);
  });

  it('signs in an existing account with AUTH_LOGIN and reports profile presence', async () => {
    const harness = createOtpHarness();
    const user = harness.seedUser({ phone: PHONE });
    harness.state.hasProfile = true;
    harness.seedChallenge({ phone: PHONE, code: CODE });

    const result = await harness.service.verifyOtp(PHONE, CODE, META);
    expect(result.user.id).toBe(user.id);
    expect(result.hasProfile).toBe(true);
    expect(harness.state.users).toHaveLength(1);
    expect(harness.state.consents).toHaveLength(0);
    expect(harness.state.audit.map((entry) => entry.action)).toEqual(['AUTH_LOGIN']);
  });

  it('restores an account pending deletion during the grace period', async () => {
    const harness = createOtpHarness();
    const user = harness.seedUser({
      phone: PHONE,
      deletedAt: new Date(),
      deletionScheduledAt: new Date(Date.now() + 86400_000),
    });
    harness.seedChallenge({ phone: PHONE, code: CODE });

    const result = await harness.service.verifyOtp(PHONE, CODE, META);
    expect(result.restoredFromDeletion).toBe(true);
    expect(user.deletedAt).toBeNull();
    expect(user.deletionScheduledAt).toBeNull();
    expect(harness.state.audit.map((entry) => entry.action)).toEqual([
      'AUTH_LOGIN',
      'ACCOUNT_DELETION_CANCELLED',
    ]);
  });
});
