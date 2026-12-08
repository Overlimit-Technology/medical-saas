/**
 * Cliente de base de datos del script de demo. Corre desde un computador lejos de la base (~250 ms por consulta), así
 * que las transacciones de los servicios, que en el servidor duran milisegundos, aquí se pasan del tope de 5 s.
 * Se deja listo un cliente igual al de la app pero con más conexiones y un tope de transacción mayor; `@/lib/prisma`
 * lo reutiliza (toma el que esté en globalThis). Este archivo se importa primero.
 */
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import dotenv from "dotenv";
import { Pool } from "pg";

dotenv.config({ path: ".env.local" });
dotenv.config();

const url = process.env.DATABASE_URL ?? process.env.DIRECT_URL;
if (!url) throw new Error("Falta DATABASE_URL.");

const g = globalThis as unknown as { prisma?: unknown; pgPool?: Pool };
const pool = new Pool({ connectionString: url, max: 16, connectionTimeoutMillis: 60_000, idleTimeoutMillis: 120_000 });
g.pgPool = pool;
g.prisma = new PrismaClient({
  adapter: new PrismaPg(pool),
  omit: { user: { passwordHash: true }, patientAccount: { passwordHash: true } },
  transactionOptions: { maxWait: 30_000, timeout: 60_000 },
});
