import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { ConfigurationError } from "../api/src/log";

export async function createStaticHandler() {
  const dist = fileURLToPath(new URL("./dist", import.meta.url));
  const assets = resolve(dist, "assets") + sep;
  const index = Bun.file(resolve(dist, "index.html"));
  if (!(await index.exists())) {
    throw new ConfigurationError("Run the web build before starting the server");
  }

  return async (pathname: string, method: string): Promise<Response> => {
    if (method !== "GET" && method !== "HEAD") {
      return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    let path: string;
    try {
      path = resolve(dist, "." + decodeURIComponent(pathname));
    } catch {
      return new Response(null, { status: 400 });
    }
    if (path !== dist && !path.startsWith(dist + sep)) {
      return new Response(null, { status: 403 });
    }

    let file = path === dist ? index : Bun.file(path);
    if (!(await file.exists())) {
      if (pathname.startsWith("/assets/") || extname(path)) {
        return new Response(null, { status: 404 });
      }
      file = index;
    }
    return new Response(method === "HEAD" ? null : file, {
      headers: {
        "Content-Type": file.type,
        "Content-Length": String(file.size),
        "Cache-Control": path.startsWith(assets)
          ? "public, max-age=31536000, immutable"
          : "no-cache",
      },
    });
  };
}
