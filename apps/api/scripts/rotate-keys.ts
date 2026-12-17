import { PrismaClient } from '@prisma/client';
import { loadConfig } from '../src/config/env';
import { CryptoService } from '../src/infra/crypto.service';

/**
 * Re-encrypts every encrypted column with the active DATA_ENCRYPTION key.
 * Run after adding a new key to DATA_ENCRYPTION_KEYS and switching
 * DATA_ENCRYPTION_ACTIVE_KEY_ID, then remove the old key once this reports
 * zero rows left on old keys.
 *
 * Usage: pnpm --filter @george/api rotate-keys
 */
async function main(): Promise<void> {
  const config = loadConfig();
  const crypto = new CryptoService(config);
  const prisma = new PrismaClient({ datasources: { db: { url: config.databaseUrl } } });
  const batchSize = 200;

  try {
    let contactsRotated = 0;
    let cursor: string | undefined;
    for (;;) {
      const batch: Array<{ id: string; valueCipher: string }> = await prisma.profileContact.findMany({
        orderBy: { id: 'asc' },
        take: batchSize,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        select: { id: true, valueCipher: true },
      });
      if (batch.length === 0) break;
      for (const row of batch) {
        if (crypto.isEncryptedWithActiveKey(row.valueCipher)) continue;
        const rotated = crypto.rotateEnvelope(row.valueCipher);
        await prisma.profileContact.update({ where: { id: row.id }, data: { valueCipher: rotated } });
        contactsRotated += 1;
      }
      cursor = batch[batch.length - 1]?.id;
      if (batch.length < batchSize) break;
    }

    let customersRotated = 0;
    cursor = undefined;
    for (;;) {
      const batch: Array<{
        id: string;
        nameCipher: string;
        phoneCipher: string;
        notesCipher: string | null;
      }> = await prisma.businessCustomer.findMany({
        orderBy: { id: 'asc' },
        take: batchSize,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        select: { id: true, nameCipher: true, phoneCipher: true, notesCipher: true },
      });
      if (batch.length === 0) break;
      for (const row of batch) {
        const nameCipher = crypto.rotateEnvelope(row.nameCipher);
        const phoneCipher = crypto.rotateEnvelope(row.phoneCipher);
        const notesCipher = row.notesCipher ? crypto.rotateEnvelope(row.notesCipher) : null;
        if (
          nameCipher === row.nameCipher &&
          phoneCipher === row.phoneCipher &&
          notesCipher === row.notesCipher
        ) {
          continue;
        }
        await prisma.businessCustomer.update({
          where: { id: row.id },
          data: { nameCipher, phoneCipher, notesCipher },
        });
        customersRotated += 1;
      }
      cursor = batch[batch.length - 1]?.id;
      if (batch.length < batchSize) break;
    }

    await prisma.auditLog.create({
      data: {
        action: 'ENCRYPTION_KEYS_ROTATED',
        actorId: null,
        actorRole: 'CLI',
        metadata: {
          activeKeyId: config.encryption.activeKeyId,
          contactsRotated,
          customersRotated,
        },
      },
    });
    console.log(
      `Re-encrypted ${contactsRotated} profile contact row(s) and ${customersRotated} business customer row(s) with key "${config.encryption.activeKeyId}".`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
