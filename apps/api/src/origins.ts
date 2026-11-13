/** Explicit development loopback aliases; production retains a single configured origin. */
export function allowedOrigins(frontendUrl: string, development: boolean) {
  const primary = new URL(frontendUrl);
  const origins = new Set([primary.origin]);
  if (development) for (const host of ['localhost', '127.0.0.1', '[::1]']) {
    origins.add(`${primary.protocol}//${host}${primary.port ? `:${primary.port}` : ''}`);
  }
  return origins;
}
