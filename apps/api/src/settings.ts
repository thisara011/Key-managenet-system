import { prisma } from './db.js';

const defaults = {
  id: 1,
  sessionTimeoutMinutes: 480,
  reminderThresholdSeconds: 60,
  maxLoginFailures: 5,
};

export async function getSystemSettings() {
  return await prisma.systemSetting.findUnique({ where: { id: 1 } }) ?? defaults;
}
