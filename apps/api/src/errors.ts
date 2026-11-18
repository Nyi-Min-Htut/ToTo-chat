import {
  MongoNetworkError,
  MongoServerSelectionError,
  MongoServerError,
} from "mongodb";
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}
export function databaseUnavailable(error: unknown) {
  return (
    error instanceof MongoNetworkError ||
    error instanceof MongoServerSelectionError ||
    (error instanceof MongoServerError &&
      [6, 7, 89, 91, 11600, 11602, 13435].includes(Number(error.code)))
  );
}
function startupHint(error: unknown) {
  if (error instanceof MongoServerSelectionError)
    return "MongoDB connection failed. Check Atlas cluster availability, Network Access IP allowlist, and TLS/network connectivity.";
  if (error instanceof MongoNetworkError)
    return "MongoDB network connection failed. Check DNS, network access, and Atlas availability.";
  if (error instanceof MongoServerError && Number(error.code) === 18)
    return "MongoDB authentication failed. Check the database credentials in MONGODB_URI.";
  if (error instanceof MongoServerError && Number(error.code) === 13)
    return "MongoDB permission denied. Check access to the configured database and permission to create indexes.";
  if (
    error instanceof MongoServerError &&
    [85, 86, 11000].includes(Number(error.code))
  )
    return "MongoDB index initialization failed. Check legacy index definitions or duplicate data; no data was deleted.";
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "EADDRINUSE"
  )
    return "The API port is already in use. Stop the other API process or check PORT in apps/api/.env.";
  return "API startup failed. Check environment configuration and database access.";
}

export function startupDiagnostic(error: unknown, mongoUri: string) {
  const hint = startupHint(error);
  if (!(error instanceof Error)) return hint;

  const secrets: string[] = [];
  const authority = mongoUri.replace(/^mongodb(?:\+srv)?:\/\//i, "").split(/[/?#]/, 1)[0] ?? "";
  const delimiter = authority.lastIndexOf("@");
  if (delimiter !== -1) {
    const credentials = authority.slice(0, delimiter);
    const separator = credentials.indexOf(":");
    const fields = separator === -1
      ? [credentials]
      : [credentials.slice(0, separator), credentials.slice(separator + 1)];
    for (const field of fields) {
      secrets.push(field);
      try {
        secrets.push(decodeURIComponent(field));
      } catch {
        // An invalid escape can be the reason the driver rejected the URI.
      }
    }
  }

  let details = `${error.name}: ${error.message}`;
  if (mongoUri) details = details.replaceAll(mongoUri, "[redacted]");
  details = details.replace(/mongodb(?:\+srv)?:\/\/\S*/gi, "[redacted]");
  for (const secret of secrets.sort((a, b) => b.length - a.length)) {
    if (secret) details = details.replaceAll(secret, "[redacted]");
  }
  return `${hint} ${details.replace(/\s+/g, " ").trim()}`;
}
