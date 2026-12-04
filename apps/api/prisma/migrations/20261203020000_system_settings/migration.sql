CREATE TABLE "SystemSetting" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "sessionTimeoutMinutes" INTEGER NOT NULL DEFAULT 480,
    "reminderThresholdSeconds" INTEGER NOT NULL DEFAULT 60,
    "maxLoginFailures" INTEGER NOT NULL DEFAULT 5,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SystemSetting_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SystemSetting_singleton" CHECK ("id" = 1),
    CONSTRAINT "SystemSetting_session_range" CHECK ("sessionTimeoutMinutes" BETWEEN 15 AND 480),
    CONSTRAINT "SystemSetting_reminder_range" CHECK ("reminderThresholdSeconds" BETWEEN 30 AND 120),
    CONSTRAINT "SystemSetting_lockout_range" CHECK ("maxLoginFailures" BETWEEN 3 AND 10)
);
