package web

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// post sends a POST to the handler with the given headers and returns the response.
func post(t *testing.T, h http.Handler, path, contentType, body string, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
	req.Host = "onto.example"
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

// TestProtectAPI_BlocksCrossSiteRequests: a page on another site can't drive or
// reset the game with the visitor's saved password, but the game's own page and
// non-browser clients can.
func TestProtectAPI_BlocksCrossSiteRequests(t *testing.T) {
	s := newTestServer(t)
	h := s.Handler()
	cmd := `{"command":"look"}`

	for name, hdr := range map[string]map[string]string{
		"Sec-Fetch-Site cross-site": {"Sec-Fetch-Site": "cross-site"},
		"Sec-Fetch-Site same-site":  {"Sec-Fetch-Site": "same-site"},
		"foreign Origin":            {"Origin": "https://evil.example"},
	} {
		assert.Equal(t, http.StatusForbidden, post(t, h, "/api/execute", "application/json", cmd, hdr).Code, name)
		assert.Equal(t, http.StatusForbidden, post(t, h, "/api/reset", "application/json", "{}", hdr).Code, name+" (reset)")
	}
	for name, hdr := range map[string]map[string]string{
		"same-origin fetch":  {"Sec-Fetch-Site": "same-origin", "Origin": "https://onto.example"},
		"matching Origin":    {"Origin": "https://onto.example"},
		"no browser headers": nil,
	} {
		assert.Equal(t, http.StatusOK, post(t, h, "/api/execute", "application/json", cmd, hdr).Code, name)
	}
}

// TestProtectAPI_RequiresJSON: a plain HTML form (which other sites can submit
// without asking) can't reach the API; only JSON requests can.
func TestProtectAPI_RequiresJSON(t *testing.T) {
	h := newTestServer(t).Handler()
	for _, ct := range []string{"text/plain", "application/x-www-form-urlencoded", "multipart/form-data", ""} {
		assert.Equal(t, http.StatusUnsupportedMediaType, post(t, h, "/api/reset", ct, "{}", nil).Code, ct)
	}
	assert.Equal(t, http.StatusOK, post(t, h, "/api/reset", "application/json; charset=utf-8", "{}", nil).Code)
}

// TestProtectAPI_LimitsBodySize: an oversized command body is refused.
func TestProtectAPI_LimitsBodySize(t *testing.T) {
	h := newTestServer(t).Handler()
	big := `{"command":"` + strings.Repeat("x", maxBodyBytes) + `"}`
	assert.Equal(t, http.StatusBadRequest, post(t, h, "/api/execute", "application/json", big, nil).Code)
}

// TestProtectAPI_RateLimitsCommands: a client sending commands far faster than
// a person can is slowed down with 429s.
func TestProtectAPI_RateLimitsCommands(t *testing.T) {
	s := newTestServer(t)
	frozen := time.Unix(0, 0) // a fixed clock, so no tokens refill mid-test
	s.commands.now = func() time.Time { return frozen }
	h := s.Handler()
	codes := map[int]int{}
	for i := 0; i < int(cmdBurst)+10; i++ {
		codes[post(t, h, "/api/execute", "application/json", `{"command":"look"}`, nil).Code]++
	}
	assert.Equal(t, int(cmdBurst), codes[http.StatusOK], "the burst gets through")
	assert.Positive(t, codes[http.StatusTooManyRequests], "then it is throttled")
}

func TestRateLimiter_RefillsOverTime(t *testing.T) {
	now := time.Unix(0, 0)
	l := newRateLimiter(2, 3)
	l.now = func() time.Time { return now }
	for i := 0; i < 3; i++ {
		assert.True(t, l.allow("a"))
	}
	assert.False(t, l.allow("a"), "burst used up")
	assert.True(t, l.allow("b"), "clients are counted separately")
	now = now.Add(time.Second) // 2 tokens back
	assert.True(t, l.allow("a"))
	assert.True(t, l.allow("a"))
	assert.False(t, l.allow("a"))
}

// TestPassword_LockoutAfterRepeatedWrongPasswords: after authMaxFailures wrong
// passwords a client is refused, even with the right one, until the lockout
// passes. Asking without a password (the browser's first request) doesn't count.
func TestPassword_LockoutAfterRepeatedWrongPasswords(t *testing.T) {
	s := newTestServer(t)
	s.password = "right"
	now := time.Unix(0, 0)
	s.auth.now = func() time.Time { return now }
	h := s.Handler()
	get := func(pw string, withAuth bool) int {
		req := httptest.NewRequest(http.MethodGet, "/api/state", nil)
		if withAuth {
			req.SetBasicAuth("me", pw)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec.Code
	}

	for i := 0; i < 20; i++ {
		require.Equal(t, http.StatusUnauthorized, get("", false), "no password: not counted")
	}
	for i := 0; i < authMaxFailures-1; i++ {
		require.Equal(t, http.StatusUnauthorized, get("wrong", true))
	}
	assert.Equal(t, http.StatusOK, get("right", true), "still allowed before the limit, and success resets the count")

	for i := 0; i < authMaxFailures; i++ {
		get("wrong", true)
	}
	assert.Equal(t, http.StatusTooManyRequests, get("right", true), "locked out, even with the right password")

	now = now.Add(authLockout + time.Second)
	assert.Equal(t, http.StatusOK, get("right", true), "the lockout expires")
}

// TestMapCap_RefusesGrowthWhenFull: once the map reaches its cap, moves are
// refused with a message saying to reset, while read-only commands and reset
// itself still work.
func TestMapCap_RefusesGrowthWhenFull(t *testing.T) {
	s := newTestServer(t)
	s.maxLocations = len(s.app.Aggregate().AllLocationIDs()) // full already
	h := s.Handler()

	var st stateDTO
	rec := post(t, h, "/api/execute", "application/json", `{"command":"shift"}`, nil)
	require.Equal(t, http.StatusOK, rec.Code)
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &st))
	assert.Contains(t, st.Response, "map is full")
	assert.Equal(t, "Q0", st.Session.Quantum, "the move didn't happen")

	rec = post(t, h, "/api/execute", "application/json", `{"command":"look"}`, nil)
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &st))
	assert.NotContains(t, st.Response, "map is full", "read-only commands still work")

	assert.Equal(t, http.StatusOK, post(t, h, "/api/reset", "application/json", "{}", nil).Code)
}

func TestMaxLocationsFromEnv(t *testing.T) {
	t.Setenv("ONTO_MAX_LOCATIONS", "")
	assert.Equal(t, defaultMaxLocations, maxLocationsFromEnv())
	t.Setenv("ONTO_MAX_LOCATIONS", "500")
	assert.Equal(t, 500, maxLocationsFromEnv())
	t.Setenv("ONTO_MAX_LOCATIONS", "nonsense")
	assert.Equal(t, defaultMaxLocations, maxLocationsFromEnv())
}

// TestSecurityHeaders: every response carries the protective headers; HSTS
// only when the request arrived over HTTPS through the proxy.
func TestSecurityHeaders(t *testing.T) {
	h := newTestServer(t).Handler()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))
	hd := rec.Header()
	assert.Contains(t, hd.Get("Content-Security-Policy"), "script-src 'self'")
	assert.Contains(t, hd.Get("Content-Security-Policy"), "frame-ancestors 'none'")
	assert.Equal(t, "nosniff", hd.Get("X-Content-Type-Options"))
	assert.Equal(t, "DENY", hd.Get("X-Frame-Options"))
	assert.Equal(t, "no-referrer", hd.Get("Referrer-Policy"))
	assert.Empty(t, hd.Get("Strict-Transport-Security"), "not over plain HTTP")

	req := httptest.NewRequest(http.MethodGet, "/api/state", nil)
	req.Header.Set("X-Forwarded-Proto", "https")
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	assert.NotEmpty(t, rec.Header().Get("Strict-Transport-Security"))
	assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"))
}

// TestClientIP: Fly's Fly-Client-IP header is only trusted on Fly (where its
// proxy sets it); elsewhere it could be forged to dodge the limits.
func TestClientIP(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.RemoteAddr = "10.0.0.1:5555"
	req.Header.Set("Fly-Client-IP", "203.0.113.9")

	t.Setenv("FLY_APP_NAME", "")
	assert.Equal(t, "10.0.0.1", clientIP(req))
	t.Setenv("FLY_APP_NAME", "onto")
	assert.Equal(t, "203.0.113.9", clientIP(req))
}
