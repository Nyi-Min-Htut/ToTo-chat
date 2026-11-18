export class ConfigurationError extends Error {}

export function logError(
  module: string,
  event: string,
  error: unknown,
  fields: { status?: number; method?: string; diagnostic?: string } = {},
) {
  const code = error && typeof error === "object" && "code" in error
    ? error.code
    : undefined;
  console.error(JSON.stringify({
    level: "error",
    module,
    event,
    errorType: error instanceof Error ? error.constructor.name : undefined,
    errorCode: typeof code === "number" || (typeof code === "string" && /^E[A-Z_]+$/.test(code))
      ? code
      : undefined,
    ...fields,
  }));
}
