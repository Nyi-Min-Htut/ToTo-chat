import { startupDiagnostic } from "./errors";
import { config } from "./config";
let database: typeof import("./database") | undefined;
try {
  database = await import("./database");
  const { connect, mongo } = database;
  const { createApp } = await import("./app");
  await connect();
  const app = createApp().listen({ hostname: config.HOST, port: config.PORT });
  console.log(`Chat API listening on port ${config.PORT}`);
  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    await app.stop(true);
    await mongo.close();
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
} catch (error) {
  process.exitCode = 1;
  console.error(startupDiagnostic(error, config.MONGODB_URI));
  try {
    await database?.mongo.close();
  } catch (closeError) {
    console.error("MongoDB cleanup failed.", startupDiagnostic(closeError, config.MONGODB_URI));
  }
}
