import { z } from "zod";
import { ConfigurationError } from "./log";

const configSchema = z.object({
  FILE_ENCRYPTION_KEY: z.string().regex(/^[a-fA-F0-9]{64}$/).optional(),
  SERVE_WEB: z.enum(["true", "false"]).default("false"),
  VAPID_PUBLIC_KEY: z.string().regex(/^[A-Za-z0-9_-]{87}$/).optional(),
  VAPID_PRIVATE_KEY: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional(),
  VAPID_SUBJECT: z.string().regex(/^mailto:[^\s@]+@[^\s@]+$/).optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  HOST: z.string().default("0.0.0.0"),
  FRONTEND_URL: z.url().default("http://localhost:3000"),
  MONGODB_URI: z.string().regex(/^mongodb(?:\+srv)?:\/\//),
  MONGODB_DATABASE: z.string().default("chat_application"),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_ACCESS_EXPIRES_IN: z
    .string()
    .regex(/^[1-9]\d*[smhd]$/)
    .default("15m"),
  JWT_REFRESH_EXPIRES_IN: z
    .string()
    .regex(/^[1-9]\d*[smhd]$/)
    .default("7d"),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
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
const vapid = [config.VAPID_PUBLIC_KEY, config.VAPID_PRIVATE_KEY, config.VAPID_SUBJECT];
if (vapid.some(Boolean) && !vapid.every(Boolean))
  throw new ConfigurationError("Configure VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT together");
if (config.NODE_ENV === "production" && !config.FRONTEND_URL.startsWith("https://"))
  throw new ConfigurationError("Production FRONTEND_URL must use HTTPS");
if (config.NODE_ENV === "production" && !config.FILE_ENCRYPTION_KEY)
  throw new ConfigurationError("Production requires FILE_ENCRYPTION_KEY (64 hexadecimal characters)");
export function duration(value: string) {
  return (
    Number(value.slice(0, -1)) *
    { s: 1000, m: 60000, h: 3600000, d: 86400000 }[value.slice(-1)]!
  );
}
