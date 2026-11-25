import { databaseUnavailable, startupDiagnostic } from "./errors";
import { ConfigurationError, logError } from "./log";
let database: typeof import("./database") | undefined;
try {
  const { config } = await import("./config");
  database = await import("./database");
  const { connect, mongo } = database;
  const { createApp } = await import("./app");
  const { purgeExpiredMessages } = await import("./messaging");
  const serveStatic = config.SERVE_WEB === "true"
    ? await (await import("../../web/static")).createStaticHandler(
        new URL("../../web/dist", import.meta.url),
      )
    : undefined;
  if (config.NODE_ENV === "development") {
    console.log("Connecting to MongoDB. Wait for the Chat API listening message before signing in.");
  }
  await connect();
  const app = createApp(serveStatic).listen({ hostname: config.HOST, port: config.PORT });
  console.log(`${serveStatic ? "Chat web and API" : "Chat API"} listening on port ${config.PORT}`);
  let stopping = false;
  let purge: Promise<void> | undefined;
  async function purgeWithRetry() {
    try {
      await purgeExpiredMessages();
    } catch (error) {
      if (!databaseUnavailable(error)) throw error;
      await Bun.sleep(2_000);
      if (!stopping) await purgeExpiredMessages();
    }
  }
  function runRetention() {
    if (stopping || purge) return;
    purge = purgeWithRetry()
      .catch((error) => logError("api.messaging", "retention.purge", error, {
        diagnostic: databaseUnavailable(error)
          ? "MongoDB was unreachable on retry. Expired messages remain unavailable. Cleanup will run again on the next scheduled pass."
          : undefined,
      }))
      .finally(() => { purge = undefined; });
  }
  runRetention();
  const retentionTimer = setInterval(runRetention, 60_000);
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    clearInterval(retentionTimer);
    try {
      await app.stop(true);
    } catch (error) {
      process.exitCode = 1;
      logError("api", "shutdown.server", error);
    } finally {
      try {
        await purge;
        await mongo.close();
      } catch (error) {
        process.exitCode = 1;
        logError("api", "shutdown.database", error);
      }
    }
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
} catch (error) {
  process.exitCode = 1;
  logError("api", "startup", error, {
    diagnostic: error instanceof ConfigurationError
      ? error.message
      : startupDiagnostic(error, process.env.MONGODB_URI ?? ""),
  });
  try {
    await database?.mongo.close();
  } catch (closeError) {
    logError("api", "startup.cleanup", closeError);
  }
}
