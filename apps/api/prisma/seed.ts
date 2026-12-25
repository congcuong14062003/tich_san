import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/crypto';

async function seed() {
  if (process.env.NODE_ENV !== 'development' || process.env.ALLOW_DEV_SEED !== 'true') {
    throw new Error('Development seed requires NODE_ENV=development and ALLOW_DEV_SEED=true');
  }
  const db = new PrismaClient();
  try {
    const email = 'dev@tichsan.test';
    const password = process.env.DEV_SEED_PASSWORD;
    if (!password || password.length < 12) throw new Error('Provide DEV_SEED_PASSWORD of at least 12 characters');
    const passwordHash = await hashPassword(password);
    await db.$transaction(async tx => {
      const user = await tx.user.upsert({
        where: { email }, update: {},
        create: {
          email, passwordHash, verifiedAt: new Date(),
          profile: { create: { name: 'Tài khoản phát triển' } }, settings: { create: {} },
          personalWorkspace: { create: { name: 'Cá nhân', kind: 'PERSONAL' } },
        },
        include: { personalWorkspace: true },
      });
      if (!user.personalWorkspace) throw new Error('Missing development workspace');
      const workspaceId = user.personalWorkspace.id;
      await tx.workspaceMember.upsert({
        where: { workspaceId_userId: { workspaceId, userId: user.id } }, update: {},
        create: { workspaceId, userId: user.id, role: 'OWNER' },
      });
    });
    console.log('Development account available:', email);
  } finally {
    await db.$disconnect();
  }
}
void seed();
