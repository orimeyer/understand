import Joi from 'joi';

/**
 * Joi schema for environment variables. Validated at boot via ConfigModule's
 * `validationSchema` option. A missing/invalid value aborts startup with a
 * non-zero exit code — fail fast, not silently.
 */
export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  PORT: Joi.number().port().default(3000),

  DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgres', 'postgresql'] })
    .required(),

  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_ACCESS_TTL_SECONDS: Joi.number().integer().min(60).default(900),

  REFRESH_TOKEN_TTL_SECONDS: Joi.number().integer().min(60).default(2592000),

  GOOGLE_CLIENT_IDS: Joi.string().min(1).required(),

  CORS_ORIGINS: Joi.string().allow('').default(''),

  THROTTLE_TTL: Joi.number().integer().min(1).default(60),
  THROTTLE_LIMIT: Joi.number().integer().min(1).default(60),

  GIT_SHA: Joi.string().allow('').default('local'),
});
