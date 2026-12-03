import { Agent as HttpAgent, createServer, request as requestHttp } from "node:http";
import { Agent as HttpsAgent, request as requestHttps } from "node:https";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createStaticHandler } from "./static.ts";
import { logError } from "../api/src/log.ts";

function startupFailure(diagnostic) {
  logError("web", "startup", undefined, { diagnostic });
  process.exit(1);
}

const port = Number(process.env.PORT);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  startupFailure("PORT must be an integer between 1 and 65535");
}

const target = process.env.API_PROXY_TARGET;
const upstream = target ? URL.parse(target) : null;
if (target && (!upstream || !["http:", "https:"].includes(upstream.protocol) ||
    upstream.username || upstream.password || upstream.pathname !== "/" || upstream.search || upstream.hash)) {
  startupFailure("API_PROXY_TARGET must be an HTTP(S) origin");
}

if (!upstream && process.env.NODE_ENV === "production") {
  startupFailure("Set API_PROXY_TARGET to the API service origin");
}

const serveStatic = await createStaticHandler().catch(error => startupFailure(error.message));
const secureUpstream = upstream?.protocol === "https:";
const requestUpstream = secureUpstream ? requestHttps : requestHttp;
const upstreamAgent = upstream && new (secureUpstream ? HttpsAgent : HttpAgent)({ keepAlive: true });
const liveBody = JSON.stringify({ ok: true, service: "chat-web" });
const liveHeaders = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Content-Length": Buffer.byteLength(liveBody),
};

function proxyRequest(req, url, upgrade = false) {
  const headers = { ...req.headers, host: upstream.host };
  if (!upgrade) {
    delete headers.connection;
  }
  return requestUpstream(upstream, {
    agent: upgrade ? false : upstreamAgent,
    signal: url.pathname === "/health/ready" ? AbortSignal.timeout(5_000) : undefined,
    method: req.method,
    path: url.pathname + url.search,
    headers,
  });
}

function apiError(res, status, message) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify({ error: message, code: status }));
}

async function serve(req, res) {
  res.on("finish", () => {
    if (res.statusCode >= 400) {
      logError("web.http", "response", undefined, { status: res.statusCode, method: req.method });
    }
  });
  const url = new URL(req.url, "http://localhost");
  const readiness = url.pathname === "/health/ready";
  if (readiness && req.method !== "GET") {
    res.writeHead(405, { Allow: "GET" }).end();
    return;
  }
  if (readiness || url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    if (!upstream) return apiError(res, 503, "The API upstream is not configured");
    const outgoing = proxyRequest(req, url);
    outgoing.on("response", response => {
      res.writeHead(response.statusCode, response.rawHeaders);
      response.on("error", error => {
        logError("web.proxy", "response", error);
        res.destroy(error);
      });
      response.pipe(res);
    });
    outgoing.on("error", error => {
      if (res.destroyed) return;
      const status = readiness ? 503 : 502;
      logError("web.proxy", "request", error, { status, method: req.method });
      if (res.headersSent) res.destroy();
      else apiError(res, status, "The API upstream is unavailable");
    });
    res.on("close", () => {
      if (!res.writableFinished) outgoing.destroy();
    });
    req.pipe(outgoing);
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }
  if (url.pathname === "/health/live") {
    res.writeHead(200, liveHeaders);
    res.end(req.method === "HEAD" ? undefined : liveBody);
    return;
  }
  const response = await serveStatic(url.pathname, req.method);
  if (res.destroyed) {
    await response.body?.cancel();
    return;
  }
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (!response.body) res.end();
  else await pipeline(Readable.fromWeb(response.body), res).catch(error => {
    if (error.code !== "ERR_STREAM_PREMATURE_CLOSE") logError("web.static", "stream", error);
  });
}

const server = createServer({
  maxHeaderSize: 32 * 1024,
  headersTimeout: 10_000,
  keepAliveTimeout: 5_000,
  connectionsCheckingInterval: 5_000,
}, (req, res) => {
  serve(req, res).catch(error => {
    logError("web", "request", error, { status: 500, method: req.method });
    if (res.headersSent || res.destroyed) res.destroy();
    else apiError(res, 500, "Internal server error");
  });
});

server.on("upgrade", (req, socket, head) => {
  const url = URL.parse(req.url, "http://localhost");
  if (url?.pathname !== "/api/ws" || !upstream) {
    const status = url?.pathname === "/api/ws" ? "503 Service Unavailable" : "404 Not Found";
    logError("web.websocket", "route.rejected", undefined, {
      status: url?.pathname === "/api/ws" ? 503 : 404,
    });
    socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    return;
  }

  const outgoing = proxyRequest(req, url, true);
  const handshakeTimeout = setTimeout(() => outgoing.destroy(), 10_000);
  outgoing.on("close", () => clearTimeout(handshakeTimeout));
  outgoing.on("upgrade", (response, peer, upstreamHead) => {
    clearTimeout(handshakeTimeout);
    const headers = [];
    for (let i = 0; i < response.rawHeaders.length; i += 2) {
      headers.push(`${response.rawHeaders[i]}: ${response.rawHeaders[i + 1]}`);
    }
    socket.write(`HTTP/1.1 101 Switching Protocols\r\n${headers.join("\r\n")}\r\n\r\n`);
    if (upstreamHead.length) socket.write(upstreamHead);
    if (head.length) peer.write(head);
    peer.on("error", error => {
      logError("web.websocket", "upstream.socket", error);
      socket.destroy();
    });
    peer.on("close", () => socket.destroy());
    socket.on("close", () => peer.destroy());
    socket.pipe(peer).pipe(socket);
  });
  outgoing.on("response", response => {
    logError("web.websocket", "upstream.rejected", undefined, { status: response.statusCode });
    response.resume();
    socket.end(`HTTP/1.1 ${response.statusCode} Rejected\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  });
  outgoing.on("error", error => {
    if (socket.destroyed) return;
    logError("web.websocket", "upgrade", error, { status: 502 });
    socket.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
  });
  socket.on("error", error => {
    logError("web.websocket", "client.socket", error);
    socket.destroy();
  });
  socket.on("close", () => outgoing.destroy());
  outgoing.end();
});

server.on("error", error => {
  logError("web", "listen", error);
  process.exitCode = 1;
});

server.listen(port, "0.0.0.0", () => console.log(`Web frontend listening on 0.0.0.0:${port}`));
