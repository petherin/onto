package web

import (
	"net"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

// This file holds the server's defences for running on the public internet:
// cross-site request blocking, a lockout after repeated wrong passwords, a
// per-client command rate limit, a cap on how big the map may grow, request
// size limits, and security headers. The password itself is in web.go.

const (
	// maxBodyBytes caps an API request body. Commands are a few dozen bytes.
	maxBodyBytes = 4 << 10

	// Wrong-password lockout: after authMaxFailures wrong passwords from one
	// client within authWindow, that client is refused for authLockout.
	authMaxFailures = 10
	authWindow      = 15 * time.Minute
	authLockout     = 15 * time.Minute

	// Command rate limit per client: a token bucket refilled at cmdRatePerSec
	// with room for a burst of cmdBurst (a multi-step double-click journey
	// sends several commands back to back).
	cmdRatePerSec = 10.0
	cmdBurst      = 40.0

	// limiterMaxClients bounds the per-client tables, so a flood from many
	// addresses can't grow them without limit.
	limiterMaxClients = 10000

	// defaultMaxLocations caps the map (ONTO_MAX_LOCATIONS overrides it). Each
	// reality move copies the neighbourhood, so a script could otherwise grow
	// the map until the small machine runs out of memory; every page refresh
	// also sends the whole map, so it would slow to a crawl well before that.
	defaultMaxLocations = 3000
)

// readOnlyCommands may run however big the map is: they inspect or manage the
// game but never add places. Everything else is refused once the map is full.
var readOnlyCommands = map[string]bool{
	"help": true, "look": true, "where": true, "ls": true, "route": true,
	"save": true, "quest": true, "y": true, "n": true, "yes": true, "no": true,
	"exit": true, "quit": true,
}

// maxLocationsFromEnv reads ONTO_MAX_LOCATIONS, falling back to the default for
// anything missing or not a positive number.
func maxLocationsFromEnv() int {
	if n, err := strconv.Atoi(strings.TrimSpace(os.Getenv("ONTO_MAX_LOCATIONS"))); err == nil && n > 0 {
		return n
	}
	return defaultMaxLocations
}

// mapFull reports whether command must be refused because the map has reached
// its cap. Called with s.mu held.
func (s *Server) mapFull(command string) bool {
	fields := strings.Fields(command)
	if len(fields) == 0 || readOnlyCommands[strings.ToLower(fields[0])] {
		return false
	}
	return len(s.app.Aggregate().AllLocationIDs()) >= s.maxLocations
}

// clientIP identifies the client for the lockout and rate limit. On Fly.io
// (FLY_APP_NAME is set on its machines) the proxy supplies the visitor's
// address in Fly-Client-IP; anywhere else that header could be forged, so the
// connection's own address is used.
func clientIP(r *http.Request) string {
	if os.Getenv("FLY_APP_NAME") != "" {
		if ip := strings.TrimSpace(r.Header.Get("Fly-Client-IP")); ip != "" {
			return ip
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// authLimiter counts wrong passwords per client and locks a client out once it
// has made too many in the window.
type authLimiter struct {
	mu      sync.Mutex
	now     func() time.Time
	clients map[string]*authRecord
}

type authRecord struct {
	failures    int
	windowStart time.Time
	lockedUntil time.Time
}

func newAuthLimiter() *authLimiter {
	return &authLimiter{now: time.Now, clients: map[string]*authRecord{}}
}

// lockedFor returns how long ip is still locked out (zero when it isn't).
func (l *authLimiter) lockedFor(ip string) time.Duration {
	l.mu.Lock()
	defer l.mu.Unlock()
	if rec := l.clients[ip]; rec != nil {
		if d := rec.lockedUntil.Sub(l.now()); d > 0 {
			return d
		}
	}
	return 0
}

// failed records a wrong password from ip.
func (l *authLimiter) failed(ip string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	rec := l.clients[ip]
	if rec == nil || now.Sub(rec.windowStart) > authWindow {
		if len(l.clients) >= limiterMaxClients {
			l.pruneLocked(now)
		}
		rec = &authRecord{windowStart: now}
		l.clients[ip] = rec
	}
	rec.failures++
	if rec.failures >= authMaxFailures {
		rec.lockedUntil = now.Add(authLockout)
	}
}

// succeeded clears ip's record after a correct password.
func (l *authLimiter) succeeded(ip string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.clients, ip)
}

// pruneLocked drops records whose window and lockout have both passed; if the
// table is still full (a flood from many addresses), it is cleared. Callers
// hold l.mu.
func (l *authLimiter) pruneLocked(now time.Time) {
	for ip, rec := range l.clients {
		if now.Sub(rec.windowStart) > authWindow && now.After(rec.lockedUntil) {
			delete(l.clients, ip)
		}
	}
	if len(l.clients) >= limiterMaxClients {
		l.clients = map[string]*authRecord{}
	}
}

// rateLimiter is a per-client token bucket for commands.
type rateLimiter struct {
	mu      sync.Mutex
	now     func() time.Time
	rate    float64
	burst   float64
	buckets map[string]*bucket
}

type bucket struct {
	tokens float64
	last   time.Time
}

func newRateLimiter(rate, burst float64) *rateLimiter {
	return &rateLimiter{now: time.Now, rate: rate, burst: burst, buckets: map[string]*bucket{}}
}

// allow takes a token for ip, reporting false when its bucket is empty.
func (l *rateLimiter) allow(ip string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	b := l.buckets[ip]
	if b == nil {
		if len(l.buckets) >= limiterMaxClients {
			// Full buckets carry no information, so dropping them all is safe.
			l.buckets = map[string]*bucket{}
		}
		b = &bucket{tokens: l.burst, last: now}
		l.buckets[ip] = b
	}
	b.tokens += now.Sub(b.last).Seconds() * l.rate
	if b.tokens > l.burst {
		b.tokens = l.burst
	}
	b.last = now
	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}

// protectAPI guards the state-changing API (every POST under /api/):
//   - only same-site requests: a browser marks a request another website made
//     it send (Sec-Fetch-Site, Origin), and those are refused, so a page you
//     visit while signed in can't drive or reset your game;
//   - a JSON content type, which another site can't send without a CORS
//     preflight this server never grants;
//   - a small body limit, and the per-client command rate limit.
//
// GET requests (the page, its files and /api/state) change nothing and pass.
func (s *Server) protectAPI(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet || r.Method == http.MethodHead || !strings.HasPrefix(r.URL.Path, "/api/") {
			next.ServeHTTP(w, r)
			return
		}
		if !sameSite(r) {
			http.Error(w, "Cross-site request refused.", http.StatusForbidden)
			return
		}
		if ct := r.Header.Get("Content-Type"); !strings.HasPrefix(strings.ToLower(strings.TrimSpace(ct)), "application/json") {
			http.Error(w, "Content-Type must be application/json.", http.StatusUnsupportedMediaType)
			return
		}
		if !s.commands.allow(clientIP(r)) {
			w.Header().Set("Retry-After", "1")
			http.Error(w, "Too many requests; slow down.", http.StatusTooManyRequests)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, maxBodyBytes)
		next.ServeHTTP(w, r)
	})
}

// sameSite reports whether r came from this site (or from a non-browser client,
// which sends neither header). Sec-Fetch-Site is trusted when present; older
// browsers send only Origin, which must then match the host.
func sameSite(r *http.Request) bool {
	switch r.Header.Get("Sec-Fetch-Site") {
	case "same-origin", "none":
		return true
	case "":
	default:
		return false
	}
	origin := r.Header.Get("Origin")
	if origin == "" {
		return true
	}
	u, err := url.Parse(origin)
	return err == nil && strings.EqualFold(u.Host, r.Host)
}

// contentSecurityPolicy lets the page load only its own files: no inline or
// third-party scripts, no framing by other sites, no plugins. Inline style
// attributes are allowed because the page's markup and canvas code use them.
const contentSecurityPolicy = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
	"img-src 'self' data:; connect-src 'self'; media-src 'self'; object-src 'none'; " +
	"base-uri 'none'; form-action 'self'; frame-ancestors 'none'"

// securityHeaders adds standard protective headers to every response. HSTS is
// only sent when the request reached Fly's proxy over HTTPS, so plain-HTTP
// local play isn't told to insist on HTTPS.
func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", contentSecurityPolicy)
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		if r.Header.Get("X-Forwarded-Proto") == "https" {
			h.Set("Strict-Transport-Security", "max-age=31536000")
		}
		if strings.HasPrefix(r.URL.Path, "/api/") {
			h.Set("Cache-Control", "no-store")
		}
		next.ServeHTTP(w, r)
	})
}
