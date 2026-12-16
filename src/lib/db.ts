import { PrismaClient } from '@prisma/client'

// Embarko sets DATA_DIR as the only writable directory in production.
// Next.js standalone mode doesn't load .env, so set DATABASE_URL at runtime.
const dataDir = process.env.DATA_DIR
if (dataDir && !process.env.DATABASE_URL?.startsWith(`file:${dataDir}`)) {
  process.env.DATABASE_URL = `file:${dataDir}/custom.db`
}

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient | undefined }

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({ log: process.env.NODE_ENV !== 'production' ? ['query'] : ['error'] })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db
