import { createReadStream } from "node:fs";
import { createServer, request as requestHttp } from "node:http";
import { request as requestHttps } from "node:https";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const port = Number(process.env.PORT);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535");
}

const dist = fileURLToPath(new URL("./dist", import.meta.url));
const index = Bun.file(resolve(dist, "index.html"));
if (!(await index.exists())) throw new Error("Run the web build before starting the server");

const target = process.env.API_PROXY_TARGET;
const upstream = target ? URL.parse(target) : null;
if (target && (!upstream || !["http:", "https:"].includes(upstream.protocol) ||
    upstream.username || upstream.password || upstream.pathname !== "/" || upstream.search || upstream.hash)) {
  throw new Error("API_PROXY_TARGET must be an HTTP(S) origin");
}

function proxyRequest(req, url) {
  const request = upstream.protocol === "https:" ? requestHttps : requestHttp;
  return request(upstream, {
    method: req.method,
    path: url.pathname + url.search,
    headers: { ...req.headers, host: upstream.host },
  });
}

function apiError(res, status, message) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify({ error: message, code: status }));
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    if (!upstream) return apiError(res, 503, "The API upstream is not configured");
    const outgoing = proxyRequest(req, url);
    outgoing.on("response", response => {
      res.writeHead(response.statusCode, response.rawHeaders);
      response.on("error", error => res.destroy(error));
      response.pipe(res);
    });
    outgoing.on("error", () => {
      if (res.headersSent) res.destroy();
      else apiError(res, 502, "The API upstream is unavailable");
    });
    res.on("close", () => outgoing.destroy());
    req.pipe(outgoing);
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }
  let path;
  try {
    path = resolve(dist, "." + decodeURIComponent(url.pathname));
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (path !== dist && !path.startsWith(dist + sep)) {
    res.writeHead(403).end();
    return;
  }

  let file = path === dist ? index : Bun.file(path);
  if (!(await file.exists())) {
    if (url.pathname.startsWith("/assets/") || extname(path)) {
      res.writeHead(404).end();
      return;
    }
    file = index;
  }
  res.writeHead(200, {
    "Content-Type": file.type,
    "Content-Length": file.size,
    "Cache-Control": path.startsWith(resolve(dist, "assets") + sep)
      ? "public, max-age=31536000, immutable" : "no-cache",
  });
  if (req.method === "HEAD") res.end();
  else createReadStream(file.name).on("error", error => res.destroy(error)).pipe(res);
});

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname !== "/api/ws" || !upstream) {
    const status = url.pathname === "/api/ws" ? "503 Service Unavailable" : "404 Not Found";
    socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    return;
  }

  const outgoing = proxyRequest(req, url);
  outgoing.on("upgrade", (response, peer, upstreamHead) => {
    const headers = [];
    for (let i = 0; i < response.rawHeaders.length; i += 2) {
      headers.push(`${response.rawHeaders[i]}: ${response.rawHeaders[i + 1]}`);
    }
    socket.write(`HTTP/1.1 101 Switching Protocols\r\n${headers.join("\r\n")}\r\n\r\n`);
    if (upstreamHead.length) socket.write(upstreamHead);
    if (head.length) peer.write(head);
    peer.on("error", () => socket.destroy());
    peer.on("close", () => socket.destroy());
    socket.on("close", () => peer.destroy());
    socket.pipe(peer).pipe(socket);
  });
  outgoing.on("response", response => {
    response.resume();
    socket.end(`HTTP/1.1 ${response.statusCode} Rejected\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  });
  outgoing.on("error", () => {
    socket.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
  });
  socket.on("error", () => socket.destroy());
  socket.on("close", () => outgoing.destroy());
  outgoing.end();
});

server.listen(port, "0.0.0.0", () => console.log(`Web frontend listening on 0.0.0.0:${port}`));
