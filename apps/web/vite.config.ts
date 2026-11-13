import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig({
  plugins: [vue(), tailwindcss()],
  server: {
    host: "localhost",
    port: 3000,
    strictPort: true,
    proxy: {
      "/api": {
        target: process.env.API_PROXY_TARGET ?? "http://127.0.0.1:3001",
        ws: true,
        configure(proxy) {
          proxy.on("error", (_error, _request, response) => {
            if (
              response &&
              "writeHead" in response &&
              !response.headersSent &&
              !response.writableEnded
            ) {
              response.writeHead(503, {
                "Content-Type": "application/json",
                "Cache-Control": "no-store",
              });
              response.end(
                JSON.stringify({
                  error:
                    "The chat API is not running. Start the backend on port 3001 and try again.",
                  code: 503,
                }),
              );
            }
          });
        },
      },
    },
  },
});
