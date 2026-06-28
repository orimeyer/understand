export type AppConfig = ReturnType<typeof configuration>;

export const configuration = () => {
  const rawOrigins = process.env.CORS_ORIGINS ?? '';
  const rawGoogleClientIds = process.env.GOOGLE_CLIENT_IDS ?? '';

  return {
    nodeEnv: process.env.NODE_ENV ?? 'development',
    port: parseInt(process.env.PORT ?? '3000', 10),
    gitSha: process.env.GIT_SHA ?? 'local',
    database: {
      url: process.env.DATABASE_URL ?? 'postgres://yaniv:yaniv@localhost:5432/yaniv',
    },
    jwt: {
      accessSecret: process.env.JWT_ACCESS_SECRET ?? '',
      accessTtlSeconds: parseInt(process.env.JWT_ACCESS_TTL_SECONDS ?? '900', 10),
    },
    refresh: {
      ttlSeconds: parseInt(process.env.REFRESH_TOKEN_TTL_SECONDS ?? '2592000', 10),
    },
    google: {
      clientIds: rawGoogleClientIds
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    },
    cors: {
      origins: rawOrigins
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    },
    throttle: {
      ttlSeconds: parseInt(process.env.THROTTLE_TTL ?? '60', 10),
      limit: parseInt(process.env.THROTTLE_LIMIT ?? '60', 10),
    },
  };
};
