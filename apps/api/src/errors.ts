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
/** Log error codes/categories only; driver messages may contain credentials or host details. */
export function startupDiagnostic(error: unknown) {
  if (error instanceof MongoServerSelectionError)
    return "MongoDB connection failed. Check Atlas cluster availability, Network Access IP allowlist, and TLS/network connectivity.";
  if (error instanceof MongoNetworkError)
    return "MongoDB network connection failed. Check DNS, network access, and Atlas availability.";
  if (error instanceof MongoServerError && Number(error.code) === 18)
    return "MongoDB authentication failed. Check the database username/password in apps/api/.env.";
  if (error instanceof MongoServerError && Number(error.code) === 13)
    return "MongoDB permission denied. Grant the database user access to chat_application and index creation.";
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
