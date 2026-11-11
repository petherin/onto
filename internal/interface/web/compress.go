package web

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"io/fs"
	"mime"
	"net/http"
	"path"
	"strconv"
	"strings"
	"sync"
	"time"
)

// compressible names the static files worth gzipping: text, which shrinks to
// a fifth or less (three.js's 2 MB to about 450 kB), unlike images.
var compressible = map[string]bool{".js": true, ".css": true, ".html": true, ".json": true, ".svg": true, ".md": true}

// vendorMaxAge is how long a browser may keep the libraries the page serves
// (three.js, about 450 kB gzipped) without asking again: they change only
// with a deliberate upgrade.
const vendorMaxAge = 7 * 24 * time.Hour

// gzipped is a static file compressed, and its entity tag.
type gzipped struct {
	body []byte
	etag string
}

// gzipStatic serves the page's own files gzipped to browsers that accept it,
// and hands everything else (other files, partial requests) to next. The
// files are embedded and never change, so each is compressed once, on its
// first request, and kept. Each carries an entity tag, so a browser that has
// it already is answered "not modified" rather than sent it again; the
// libraries under vendor/ may be kept a week without asking at all.
func gzipStatic(fsys fs.FS, next http.Handler) http.Handler {
	var cache sync.Map // name → gzipped
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if (r.Method != http.MethodGet && r.Method != http.MethodHead) || r.Header.Get("Range") != "" ||
			!acceptsGzip(r.Header.Get("Accept-Encoding")) || strings.HasSuffix(r.URL.Path, "/index.html") {
			next.ServeHTTP(w, r)
			return
		}
		name := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
		if name == "" || strings.HasSuffix(r.URL.Path, "/") {
			name = path.Join(name, "index.html")
		}
		ext := path.Ext(name)
		if !compressible[ext] {
			next.ServeHTTP(w, r)
			return
		}
		body, ok := cache.Load(name)
		if !ok {
			raw, err := fs.ReadFile(fsys, name)
			if err != nil { // missing, or a directory: the file server answers
				next.ServeHTTP(w, r)
				return
			}
			var buf bytes.Buffer
			zw, _ := gzip.NewWriterLevel(&buf, gzip.BestCompression)
			_, _ = zw.Write(raw)
			_ = zw.Close()
			sum := sha256.Sum256(raw)
			body, _ = cache.LoadOrStore(name, gzipped{buf.Bytes(), `"` + hex.EncodeToString(sum[:8]) + `-gz"`})
		}
		file := body.(gzipped)
		h := w.Header()
		h.Set("ETag", file.etag)
		if strings.HasPrefix(name, "vendor/") {
			h.Set("Cache-Control", "max-age="+strconv.Itoa(int(vendorMaxAge.Seconds())))
		} else {
			h.Set("Cache-Control", "no-cache") // keep it, but ask whether it changed
		}
		h.Set("Content-Encoding", "gzip")
		h.Add("Vary", "Accept-Encoding")
		if ct := mime.TypeByExtension(ext); ct != "" {
			h.Set("Content-Type", ct)
		}
		http.ServeContent(w, r, name, time.Time{}, bytes.NewReader(file.body))
	})
}

// acceptsGzip reports whether an Accept-Encoding header allows gzip (and
// doesn't refuse it with q=0).
func acceptsGzip(header string) bool {
	for _, part := range strings.Split(header, ",") {
		enc, params, _ := strings.Cut(strings.TrimSpace(part), ";")
		if !strings.EqualFold(strings.TrimSpace(enc), "gzip") {
			continue
		}
		q := strings.ReplaceAll(strings.TrimSpace(params), " ", "")
		return q != "q=0" && q != "q=0.0" && q != "q=0.00" && q != "q=0.000"
	}
	return false
}
