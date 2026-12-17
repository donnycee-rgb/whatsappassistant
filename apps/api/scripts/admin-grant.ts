import { PrismaClient } from '@prisma/client';
import { maskPhone, normalizeKenyanPhone, ROLES } from '@george/shared';
import { loadConfig } from '../src/config/env';

/**
 * Grants a trust & safety role to an existing account, identified by phone.
 * This is the only way to create the first STAFF/ADMIN account; there is no
 * public endpoint that can change roles.
 *
 * Usage: pnpm --filter @george/api admin:grant -- 0712345678 ADMIN
 *        pnpm --filter @george/api admin:grant -- +254712345678 STAFF
 */
async function main(): Promise<void> {
  const args = process.argv.slice(2).filter((arg) => arg !== '--');
  const [phoneArg, roleArg = 'ADMIN'] = args;
  if (!phoneArg) {
    throw new Error('Usage: admin:grant -- <kenyan phone> [ADMIN|STAFF]');
  }
  const phone = normalizeKenyanPhone(phoneArg);
  if (!phone) throw new Error('Phone must be a valid Kenyan mobile number (07XXXXXXXX, 01XXXXXXXX, +2547XXXXXXXX or +2541XXXXXXXX)');
  if (roleArg !== 'ADMIN' && roleArg !== 'STAFF') {
    throw new Error(`Role must be one of: ${ROLES.filter((role) => role !== 'USER').join(', ')}`);
  }

  const config = loadConfig();
  const prisma = new PrismaClient({ datasources: { db: { url: config.databaseUrl } } });
  try {
    const user = await prisma.user.findUnique({ where: { phone }, select: { id: true, role: true, deletedAt: true } });
    if (!user || user.deletedAt !== null) {
      throw new Error(`No active account exists for ${maskPhone(phone)}. The person must sign up first.`);
    }
    if (user.role === roleArg) {
      console.log(`${maskPhone(phone)} already has role ${roleArg}.`);
      return;
    }
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { role: roleArg } }),
      prisma.auditLog.create({
        data: {
          action: 'ADMIN_ROLE_GRANTED',
          actorId: null,
          actorRole: 'CLI',
          subjectType: 'user',
          subjectId: user.id,
          metadata: { role: roleArg, previousRole: user.role },
        },
      }),
    ]);
    console.log(`Granted ${roleArg} to ${maskPhone(phone)} (was ${user.role}).`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
