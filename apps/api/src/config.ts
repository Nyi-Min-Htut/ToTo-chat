import { z } from "zod/mini";
import { ConfigurationError } from "./log";

const configSchema = z.object({
  FILE_ENCRYPTION_KEY: z.optional(z.string().check(z.regex(/^[a-fA-F0-9]{64}$/))),
  RESEND_API_KEY: z.optional(z.string().check(z.minLength(1))),
  ACCOUNT_EMAIL_FROM: z.optional(z.string().check(z.minLength(1))),
  SERVE_WEB: z._default(z.enum(["true", "false"]), "false"),
  VAPID_PUBLIC_KEY: z.optional(z.string().check(z.regex(/^[A-Za-z0-9_-]{87}$/))),
  VAPID_PRIVATE_KEY: z.optional(z.string().check(z.regex(/^[A-Za-z0-9_-]{43}$/))),
  VAPID_SUBJECT: z.optional(z.string().check(z.regex(/^mailto:[^\s@]+@[^\s@]+$/))),
  PORT: z._default(z.pipe(z.coerce.number(), z.int().check(z.gte(1), z.lte(65535))), 3001),
  HOST: z._default(z.string(), "0.0.0.0"),
  FRONTEND_URL: z._default(z.url(), "http://localhost:3000"),
  MONGODB_URI: z.string().check(z.regex(/^mongodb(?:\+srv)?:\/\//)),
  MONGODB_DATABASE: z._default(z.string(), "chat_application"),
  JWT_ACCESS_SECRET: z.string().check(z.minLength(32)),
  JWT_REFRESH_SECRET: z.string().check(z.minLength(32)),
  JWT_ACCESS_EXPIRES_IN: z._default(z.string().check(z.regex(/^[1-9]\d*[smhd]$/)), "15m"),
  JWT_REFRESH_EXPIRES_IN: z._default(z.string().check(z.regex(/^[1-9]\d*[smhd]$/)), "7d"),
  NODE_ENV: z._default(z.enum(["development", "test", "production"]), "development"),
});
const parsed = configSchema.safeParse(process.env);
if (!parsed.success) {
  const fields = [
    ...new Set(parsed.error.issues.map((issue) => issue.path.join("."))),
  ];
  throw new ConfigurationError(
    `Invalid API environment variables: ${fields.join(", ")}. Check apps/api/.env and .env.example.`,
  );
}
export const config = parsed.data;
if (Boolean(config.RESEND_API_KEY) !== Boolean(config.ACCOUNT_EMAIL_FROM))
  throw new ConfigurationError("Configure RESEND_API_KEY and ACCOUNT_EMAIL_FROM together");
const vapid = [config.VAPID_PUBLIC_KEY, config.VAPID_PRIVATE_KEY, config.VAPID_SUBJECT];
if (vapid.some(Boolean) && !vapid.every(Boolean))
  throw new ConfigurationError("Configure VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT together");
if (config.NODE_ENV === "production") {
  const frontend = new URL(config.FRONTEND_URL);
  if (frontend.protocol !== "https:" || frontend.href !== frontend.origin + "/")
    throw new ConfigurationError("Production FRONTEND_URL must be an HTTPS origin");
  if (config.JWT_ACCESS_SECRET === config.JWT_REFRESH_SECRET ||
      [config.JWT_ACCESS_SECRET, config.JWT_REFRESH_SECRET].some(secret => secret.startsWith("replace_with_")))
    throw new ConfigurationError("Production requires distinct JWT secrets generated for this deployment");
  if (!config.FILE_ENCRYPTION_KEY)
    throw new ConfigurationError("Production requires FILE_ENCRYPTION_KEY (64 hexadecimal characters)");
}
export function duration(value: string) {
  return (
    Number(value.slice(0, -1)) *
    { s: 1000, m: 60000, h: 3600000, d: 86400000 }[value.slice(-1)]!
  );
}
