use std::{
    env,
    error::Error,
    path::{Component, Path, PathBuf},
    sync::Arc,
    time::Duration,
};

use http_body_util::{BodyExt, Full, combinators::UnsyncBoxBody};
use hyper::{
    Method, Request, Response, StatusCode, Uri,
    body::{Bytes, Incoming},
    header::{self, HeaderMap, HeaderName, HeaderValue},
    server::conn::http1,
    service::service_fn,
    upgrade,
};
use hyper_rustls::{HttpsConnector, HttpsConnectorBuilder};
use hyper_util::{
    client::legacy::{Client, connect::HttpConnector},
    rt::{TokioExecutor, TokioIo, TokioTimer},
};
use percent_encoding::percent_decode_str;
use tokio::{
    fs,
    io::copy_bidirectional_with_sizes,
    net::TcpListener,
    sync::{OwnedSemaphorePermit, Semaphore},
    time::timeout,
};
use tower_http::services::ServeFile;
use tower_service::Service;

type BoxError = Box<dyn Error + Send + Sync>;
type Body = UnsyncBoxBody<Bytes, BoxError>;
type Upstream = Client<HttpsConnector<HttpConnector>, Incoming>;

const CSP: &str = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.giphy.com; font-src 'self'; media-src 'self' blob:; connect-src 'self' https://api.giphy.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

struct Server {
    dist: PathBuf,
    index: PathBuf,
    upstream: Option<(Uri, Upstream)>,
    production: bool,
}

fn main() -> Result<(), BoxError> {
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .max_blocking_threads(8)
        .build()?
        .block_on(serve())
}

async fn serve() -> Result<(), BoxError> {
    let port: u16 = env::var("PORT")?.parse()?;
    if port == 0 {
        return Err("PORT must be between 1 and 65535".into());
    }
    let production = env::var("NODE_ENV").is_ok_and(|env| env == "production");
    let upstream = env::var("API_PROXY_TARGET")
        .ok()
        .filter(|raw| !raw.is_empty())
        .map(|raw| upstream_origin(&raw))
        .transpose()?;
    if production && upstream.is_none() {
        return Err("Set API_PROXY_TARGET to the API service origin".into());
    }
    let upstream = upstream
        .map(|uri| -> Result<_, BoxError> {
            let mut connector = HttpConnector::new();
            connector.enforce_http(false);
            connector.set_connect_timeout(Some(Duration::from_secs(5)));
            let builder = HttpsConnectorBuilder::new();
            let builder = if uri.scheme_str() == Some("https") {
                builder.with_native_roots()?
            } else {
                builder.with_webpki_roots()
            };
            let connector = builder
                .https_or_http()
                .enable_http1()
                .wrap_connector(connector);
            let client = Client::builder(TokioExecutor::new())
                .pool_idle_timeout(Duration::from_secs(25))
                .pool_timer(TokioTimer::new())
                .pool_max_idle_per_host(8)
                .build(connector);
            Ok((uri, client))
        })
        .transpose()?;
    let dist = fs::canonicalize("apps/web/dist").await?;
    let index = dist.join("index.html");
    if !fs::metadata(&index).await?.is_file() {
        return Err("Run the web build before starting the server".into());
    }
    let state = Arc::new(Server {
        dist,
        index,
        upstream,
        production,
    });
    let listeners = Arc::new(Semaphore::new(1024));
    let listener = TcpListener::bind(("0.0.0.0", port)).await?;
    eprintln!("Web frontend listening on port {port}");
    loop {
        let permit = listeners.clone().acquire_owned().await?;
        let socket = match listener.accept().await {
            Ok((socket, _)) => socket,
            Err(error) => {
                eprintln!("Accept failed: {error}");
                tokio::time::sleep(Duration::from_millis(100)).await;
                continue;
            }
        };
        let state = state.clone();
        let permit = Arc::new(permit);
        tokio::spawn(async move {
            let _ = socket.set_nodelay(true);
            let _ = http1::Builder::new()
                .timer(TokioTimer::new())
                .header_read_timeout(Duration::from_secs(10))
                .max_buf_size(32 * 1024)
                .serve_connection(
                    TokioIo::new(socket),
                    service_fn(move |request| route(state.clone(), request, permit.clone())),
                )
                .with_upgrades()
                .await;
        });
    }
}

fn upstream_origin(raw: &str) -> Result<Uri, BoxError> {
    let uri: Uri = raw.parse()?;
    if !matches!(uri.scheme_str(), Some("http" | "https"))
        || uri
            .authority()
            .is_none_or(|authority| authority.host().is_empty() || authority.as_str().contains('@'))
        || uri.path() != "/"
        || uri.query().is_some()
        || raw.contains('#')
    {
        return Err("API_PROXY_TARGET must be an HTTP(S) origin".into());
    }
    Ok(uri)
}

async fn route(
    state: Arc<Server>,
    request: Request<Incoming>,
    permit: Arc<OwnedSemaphorePermit>,
) -> Result<Response<Body>, std::convert::Infallible> {
    let path = request.uri().path();
    let upgrading = request.headers().contains_key(header::UPGRADE);
    let response = if upgrading && path != "/api/ws" {
        empty(StatusCode::NOT_FOUND)
    } else if path == "/api" || path.starts_with("/api/") {
        if let Some((target, upstream)) = &state.upstream {
            proxy(target, upstream, request, upgrading, permit).await
        } else {
            api_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "The API upstream is not configured",
            )
        }
    } else if request.method() != Method::GET && request.method() != Method::HEAD {
        let mut response = empty(StatusCode::METHOD_NOT_ALLOWED);
        response
            .headers_mut()
            .insert(header::ALLOW, HeaderValue::from_static("GET, HEAD"));
        response
    } else if path == "/health/live" {
        json(
            StatusCode::OK,
            if request.method() == Method::HEAD {
                ""
            } else {
                r#"{"ok":true,"service":"chat-web"}"#
            },
        )
    } else {
        static_file(&state, request).await
    };
    Ok(response)
}

fn remove_hop_headers(headers: &mut HeaderMap) {
    let named: Vec<HeaderName> = headers
        .get_all(header::CONNECTION)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(','))
        .filter_map(|value| value.trim().parse().ok())
        .collect();
    for name in named {
        headers.remove(name);
    }
    for name in [
        "connection",
        "keep-alive",
        "proxy-connection",
        "proxy-authenticate",
        "proxy-authorization",
        "te",
        "trailer",
        "transfer-encoding",
        "upgrade",
    ] {
        headers.remove(name);
    }
}

fn websocket_headers(headers: &mut HeaderMap) {
    headers.insert(header::CONNECTION, HeaderValue::from_static("upgrade"));
    headers.insert(header::UPGRADE, HeaderValue::from_static("websocket"));
}

async fn proxy(
    target: &Uri,
    upstream: &Upstream,
    mut request: Request<Incoming>,
    upgrading: bool,
    permit: Arc<OwnedSemaphorePermit>,
) -> Response<Body> {
    if upgrading
        && request
            .headers()
            .get(header::UPGRADE)
            .is_none_or(|value| !value.as_bytes().eq_ignore_ascii_case(b"websocket"))
    {
        return empty(StatusCode::BAD_REQUEST);
    }
    let path = request
        .uri()
        .path_and_query()
        .map_or("/", |path| path.as_str());
    let Ok(uri) = Uri::builder()
        .scheme(target.scheme_str().unwrap())
        .authority(target.authority().unwrap().clone())
        .path_and_query(path)
        .build()
    else {
        return empty(StatusCode::BAD_REQUEST);
    };
    let incoming_upgrade = upgrading.then(|| upgrade::on(&mut request));
    remove_hop_headers(request.headers_mut());
    for name in [
        "host",
        "forwarded",
        "x-forwarded-for",
        "x-forwarded-host",
        "x-forwarded-proto",
    ] {
        request.headers_mut().remove(name);
    }
    if upgrading {
        websocket_headers(request.headers_mut());
    }
    *request.uri_mut() = uri;
    let mut response = match timeout(Duration::from_secs(90), upstream.request(request)).await {
        Ok(Ok(response)) => response,
        Ok(Err(_)) => return api_error(StatusCode::BAD_GATEWAY, "The API upstream is unavailable"),
        Err(_) => return api_error(StatusCode::GATEWAY_TIMEOUT, "The API upstream timed out"),
    };
    if response.status() == StatusCode::SWITCHING_PROTOCOLS {
        let Some(incoming_upgrade) = incoming_upgrade else {
            return api_error(StatusCode::BAD_GATEWAY, "Unexpected upstream upgrade");
        };
        let outgoing_upgrade = upgrade::on(&mut response);
        remove_hop_headers(response.headers_mut());
        websocket_headers(response.headers_mut());
        tokio::spawn(async move {
            let _permit = permit;
            if let Ok((incoming, outgoing)) = tokio::try_join!(incoming_upgrade, outgoing_upgrade) {
                let _ = copy_bidirectional_with_sizes(
                    &mut TokioIo::new(incoming),
                    &mut TokioIo::new(outgoing),
                    4096,
                    4096,
                )
                .await;
            }
        });
    } else {
        remove_hop_headers(response.headers_mut());
    }
    response.map(|body| body.map_err(Into::into).boxed_unsync())
}

async fn static_file(state: &Server, request: Request<Incoming>) -> Response<Body> {
    let path = request.uri().path();
    let Ok(decoded) = percent_decode_str(path.trim_start_matches('/')).decode_utf8() else {
        return empty(StatusCode::BAD_REQUEST);
    };
    let relative = Path::new(decoded.as_ref());
    if decoded.contains(['\\', '\0'])
        || relative
            .components()
            .any(|part| !matches!(part, Component::Normal(_)))
    {
        return empty(StatusCode::FORBIDDEN);
    }
    let asset = decoded.starts_with("assets/");
    let mut selected = state.index.clone();
    if !decoded.is_empty() {
        match fs::canonicalize(state.dist.join(relative)).await {
            Ok(path) if !path.starts_with(&state.dist) => return empty(StatusCode::FORBIDDEN),
            Ok(path)
                if fs::metadata(&path)
                    .await
                    .is_ok_and(|metadata| metadata.is_file()) =>
            {
                selected = path
            }
            _ if asset || relative.extension().is_some() => return empty(StatusCode::NOT_FOUND),
            _ => {}
        }
    }
    let mut response = ServeFile::new(selected)
        .with_buf_chunk_size(16 * 1024)
        .call(request)
        .await
        .expect("ServeFile error type is infallible")
        .map(|body| body.map_err(Into::into).boxed_unsync());
    let headers = response.headers_mut();
    for (name, value) in [
        ("content-security-policy", CSP),
        (
            "permissions-policy",
            "camera=(), geolocation=(), microphone=(self)",
        ),
        ("referrer-policy", "no-referrer"),
        ("x-content-type-options", "nosniff"),
        ("x-frame-options", "DENY"),
    ] {
        headers.insert(
            HeaderName::from_static(name),
            HeaderValue::from_static(value),
        );
    }
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static(if asset {
            "public, max-age=31536000, immutable"
        } else {
            "no-cache"
        }),
    );
    if state.production {
        headers.insert(
            header::STRICT_TRANSPORT_SECURITY,
            HeaderValue::from_static("max-age=31536000"),
        );
    }
    response
}

fn empty(status: StatusCode) -> Response<Body> {
    reply(status, Bytes::new())
}

fn api_error(status: StatusCode, message: &str) -> Response<Body> {
    json(
        status,
        format!(r#"{{"error":"{message}","code":{}}}"#, status.as_u16()),
    )
}

fn json(status: StatusCode, content: impl Into<Bytes>) -> Response<Body> {
    let mut response = reply(status, content.into());
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json"),
    );
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

fn reply(status: StatusCode, content: Bytes) -> Response<Body> {
    let mut response = Response::new(
        Full::new(content)
            .map_err(|never| match never {})
            .boxed_unsync(),
    );
    *response.status_mut() = status;
    response
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn upstream_is_a_fixed_http_origin() {
        for valid in [
            "http://127.0.0.1:3001",
            "https://api.example.org/",
            "http://[::1]:3001",
        ] {
            assert!(upstream_origin(valid).is_ok(), "{valid}");
        }
        for invalid in [
            "//api.example.org",
            "ftp://api.example.org",
            "http://user@host",
            "https://host/query",
            "https://host/?q=1",
            "https://host/#fragment",
        ] {
            assert!(upstream_origin(invalid).is_err(), "{invalid}");
        }
    }

    #[test]
    fn removes_hop_headers_without_losing_auth() {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::CONNECTION,
            HeaderValue::from_static("upgrade, X-Connection-Only"),
        );
        headers.insert(header::UPGRADE, HeaderValue::from_static("websocket"));
        headers.insert("x-connection-only", HeaderValue::from_static("1"));
        headers.insert(header::COOKIE, HeaderValue::from_static("access=fixture"));
        remove_hop_headers(&mut headers);
        assert!(!headers.contains_key(header::CONNECTION));
        assert!(!headers.contains_key(header::UPGRADE));
        assert!(!headers.contains_key("x-connection-only"));
        assert_eq!(headers[header::COOKIE], "access=fixture");
    }
}
