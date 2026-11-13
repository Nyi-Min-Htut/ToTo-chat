import { startupDiagnostic } from "./errors";
import { config } from "./config";
import { connect, mongo } from "./database";
import { createApp } from "./app";
try {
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
  console.error(startupDiagnostic(error));
  await mongo.close();
  process.exitCode = 1;
}
