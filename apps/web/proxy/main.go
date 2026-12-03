package main

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path/filepath"
	"runtime/debug"
	"strconv"
	"strings"
	"time"
)

func main() {
	// A soft limit for Go-managed memory. Existing connections can exceed it.
	debug.SetMemoryLimit(12 << 20)
	port, err := strconv.Atoi(os.Getenv("PORT"))
	if err != nil || port < 1 || port > 65535 {
		log.Fatal("PORT must be an integer between 1 and 65535")
	}
	dist, err := os.OpenRoot("apps/web/dist")
	if err != nil {
		log.Fatal("Run the web build before starting the server")
	}
	defer dist.Close()
	if info, err := dist.Stat("index.html"); err != nil || !info.Mode().IsRegular() {
		log.Fatal("Run the web build before starting the server")
	}

	var upstream *httputil.ReverseProxy
	if raw := os.Getenv("API_PROXY_TARGET"); raw != "" {
		target, err := url.Parse(raw)
		if err != nil || (target.Scheme != "http" && target.Scheme != "https") ||
			target.Hostname() == "" || target.User != nil ||
			(target.Path != "" && target.Path != "/") || target.RawQuery != "" ||
			target.ForceQuery || target.Fragment != "" {
			log.Fatal("API_PROXY_TARGET must be an HTTP(S) origin")
		}
		transport := http.DefaultTransport.(*http.Transport).Clone()
		transport.MaxIdleConns = 16
		transport.MaxIdleConnsPerHost = 16
		transport.IdleConnTimeout = 30 * time.Second
		transport.ResponseHeaderTimeout = 30 * time.Second
		transport.DisableCompression = true
		upstream = &httputil.ReverseProxy{
			Transport: transport,
			Rewrite: func(request *httputil.ProxyRequest) {
				request.SetURL(target)
				request.Out.URL.RawQuery = request.In.URL.RawQuery
			},
			ErrorHandler: func(w http.ResponseWriter, r *http.Request, err error) {
				log.Printf("Web upstream request failed (%T)", err)
				status := http.StatusBadGateway
				if r.URL.Path == "/health/ready" {
					status = http.StatusServiceUnavailable
				}
				apiError(w, status, "The API upstream is unavailable")
			},
		}
	} else if os.Getenv("NODE_ENV") == "production" {
		log.Fatal("Set API_PROXY_TARGET to the API service origin")
	}

	addr := "0.0.0.0:" + strconv.Itoa(port)
	server := http.Server{
		Addr:              addr,
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       30 * time.Second,
		MaxHeaderBytes:    32 << 10,
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			path := r.URL.Path
			if r.Header.Get("Upgrade") != "" && path != "/api/ws" {
				w.WriteHeader(http.StatusNotFound)
				return
			}
			readiness := path == "/health/ready"
			if readiness {
				if r.Method != http.MethodGet {
					w.Header().Set("Allow", "GET")
					w.WriteHeader(http.StatusMethodNotAllowed)
					return
				}
				ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
				defer cancel()
				r = r.WithContext(ctx)
			}
			if readiness || path == "/api" || strings.HasPrefix(path, "/api/") {
				if upstream == nil {
					apiError(w, http.StatusServiceUnavailable, "The API upstream is not configured")
					return
				}
				upstream.ServeHTTP(w, r)
				return
			}
			if r.Method != http.MethodGet && r.Method != http.MethodHead {
				w.Header().Set("Allow", "GET, HEAD")
				w.WriteHeader(http.StatusMethodNotAllowed)
				return
			}
			if path == "/health/live" {
				w.Header().Set("Content-Type", "application/json")
				w.Header().Set("Cache-Control", "no-store")
				if r.Method == http.MethodGet {
					_, _ = w.Write([]byte(`{"ok":true,"service":"chat-web"}`))
				}
				return
			}
			serveStatic(dist, w, r)
		}),
	}
	log.Printf("Web frontend listening on %s", addr)
	log.Fatal(server.ListenAndServe())
}

func apiError(w http.ResponseWriter, status int, message string) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"error": message, "code": status})
}

func serveStatic(dist *os.Root, w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.giphy.com; manifest-src 'self'; worker-src 'self'; font-src 'self'; media-src 'self' blob:; connect-src 'self' https://api.giphy.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
	w.Header().Set("Permissions-Policy", "camera=(), geolocation=(), microphone=(self)")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("X-Frame-Options", "DENY")
	if os.Getenv("NODE_ENV") == "production" {
		w.Header().Set("Strict-Transport-Security", "max-age=31536000")
	}
	name := filepath.Clean(strings.TrimPrefix(r.URL.Path, "/"))
	if !filepath.IsLocal(name) {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	if name == "." {
		name = "index.html"
	}
	file, err := dist.Open(name)
	if err != nil || !isRegular(file) {
		if file != nil {
			file.Close()
		}
		if strings.HasPrefix(r.URL.Path, "/assets/") || filepath.Ext(name) != "" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		name = "index.html"
		file, err = dist.Open(name)
		if err != nil {
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	cache := "no-cache"
	if strings.HasPrefix(name, "assets/") {
		cache = "public, max-age=31536000, immutable"
	}
	w.Header().Set("Cache-Control", cache)
	if name == "manifest.webmanifest" {
		w.Header().Set("Content-Type", "application/manifest+json")
	}
	http.ServeContent(w, r, name, info.ModTime(), file)
}

func isRegular(file *os.File) bool {
	info, err := file.Stat()
	return err == nil && info.Mode().IsRegular()
}
