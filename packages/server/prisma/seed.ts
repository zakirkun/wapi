import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  // Placeholder seed. Add demo session row if env DEV_SEED_SESSION=1.
  if (process.env.DEV_SEED_SESSION !== '1') return;
  await prisma.session.upsert({
    where: { name: 'dev' },
    create: { name: 'dev', apiKey: 'dev-api-key-please-change' },
    update: {},
  });
  // eslint-disable-next-line no-console
  console.log('seeded dev session');
}

main()
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
