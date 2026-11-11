package web

import (
	"compress/gzip"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestStatic_GzippedWhenAccepted(t *testing.T) {
	s := newTestServer(t)
	srv := httptest.NewServer(s.Handler())
	defer srv.Close()

	get := func(path, enc string) *http.Response {
		req, err := http.NewRequest(http.MethodGet, srv.URL+path, nil)
		require.NoError(t, err)
		// Set explicitly so the client neither asks for nor undoes gzip itself.
		req.Header.Set("Accept-Encoding", enc)
		res, err := http.DefaultTransport.RoundTrip(req)
		require.NoError(t, err)
		t.Cleanup(func() { _ = res.Body.Close() })
		return res
	}

	// three.js, gzipped, and it unpacks to the real file.
	res := get("/vendor/three/three.core.js", "gzip, deflate, br")
	require.Equal(t, http.StatusOK, res.StatusCode)
	assert.Equal(t, "gzip", res.Header.Get("Content-Encoding"))
	assert.Contains(t, res.Header.Get("Content-Type"), "javascript")
	assert.Contains(t, res.Header.Get("Vary"), "Accept-Encoding")
	zr, err := gzip.NewReader(res.Body)
	require.NoError(t, err)
	raw, err := io.ReadAll(zr)
	require.NoError(t, err)
	want, err := staticFS.ReadFile("static/vendor/three/three.core.js")
	require.NoError(t, err)
	assert.Equal(t, want, raw)
	assert.Less(t, res.ContentLength, int64(len(want)/3), "gzip should shrink three.js to well under a third")

	// Kept a week without asking; and then, asked, not sent again.
	assert.Equal(t, "max-age=604800", res.Header.Get("Cache-Control"))
	etag := res.Header.Get("ETag")
	require.NotEmpty(t, etag)
	req, err := http.NewRequest(http.MethodGet, srv.URL+"/vendor/three/three.core.js", nil)
	require.NoError(t, err)
	req.Header.Set("Accept-Encoding", "gzip")
	req.Header.Set("If-None-Match", etag)
	again, err := http.DefaultTransport.RoundTrip(req)
	require.NoError(t, err)
	_ = again.Body.Close()
	assert.Equal(t, http.StatusNotModified, again.StatusCode, "the browser has it already")

	// The page itself, at /: always asked about, as it changes with each
	// deploy.
	res = get("/", "gzip")
	assert.Equal(t, "no-cache", res.Header.Get("Cache-Control"))
	assert.Equal(t, "gzip", res.Header.Get("Content-Encoding"))
	assert.Contains(t, res.Header.Get("Content-Type"), "text/html")

	// Plain to a browser that doesn't take gzip, or refuses it.
	for _, enc := range []string{"", "identity", "gzip;q=0"} {
		res = get("/app.js", enc)
		assert.Equal(t, http.StatusOK, res.StatusCode, enc)
		assert.Empty(t, res.Header.Get("Content-Encoding"), enc)
	}

	// Missing files are still a plain 404.
	res = get("/no-such-file.js", "gzip")
	assert.Equal(t, http.StatusNotFound, res.StatusCode)
	assert.Empty(t, res.Header.Get("Content-Encoding"))
}

func TestAcceptsGzip(t *testing.T) {
	for header, want := range map[string]bool{
		"gzip": true, "deflate, gzip;q=0.8": true, "GZIP": true, "br, gzip ; q=1": true,
		"": false, "br": false, "gzip;q=0": false, "gzip; q=0.000": false, "x-gzip": false,
	} {
		assert.Equal(t, want, acceptsGzip(header), header)
	}
}
