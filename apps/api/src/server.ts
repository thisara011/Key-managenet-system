import 'dotenv/config';
import { app } from './app.js';
import { prisma } from './db.js';
import { expireDueHandovers, sendApproachingExpiryReminders } from './handovers.js';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) throw new Error('SESSION_SECRET must contain at least 32 characters');
if (process.env.NODE_ENV === 'production' && !process.env.APP_ORIGIN?.startsWith('https://')) throw new Error('APP_ORIGIN must be HTTPS in production');

const port = Number(process.env.PORT ?? 3001);
const server = app.listen(port, () => console.log(`BKMS API listening on port ${port}`));

const worker = setInterval(() => {
  void expireDueHandovers().then(() => sendApproachingExpiryReminders()).catch((error) => console.error('Handover worker failed', error));
}, 10_000);
worker.unref();

async function shutdown() {
  clearInterval(worker);
  server.close();
  await prisma.$disconnect();
}
process.on('SIGINT', () => { void shutdown(); });
process.on('SIGTERM', () => { void shutdown(); });
