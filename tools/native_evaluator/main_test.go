package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func fixture(t *testing.T) (*evaluator, string) {
	t.Helper()
	root := t.TempDir()
	files := map[string][]byte{
		"index.html": []byte("<!doctype html><title>Game fixture</title>"),
		"evaluator.html": []byte("<!doctype html><title>Evaluator fixture</title>"),
		"engine/test.js": []byte("'use strict'; globalThis.fixture = true;"),
		"manifest.webmanifest": []byte("{\"name\":\"fixture\"}"),
	}
	hashes := map[string]string{}
	for name, payload := range files {
		full := filepath.Join(root, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(full), 0755); err != nil { t.Fatal(err) }
		if err := os.WriteFile(full, payload, 0644); err != nil { t.Fatal(err) }
		hashes[name] = digest(payload)
	}
	raw, err := json.Marshal(map[string]any{
		"schema": "steelmoth-native-evaluator/v1", "files": hashes,
		"source": map[string]string{"commit": strings.Repeat("1", 40), "tree": strings.Repeat("2", 40)},
	})
	if err != nil { t.Fatal(err) }
	if err := os.WriteFile(filepath.Join(root, manifestName), raw, 0644); err != nil { t.Fatal(err) }
	p, err := loadEvaluator(root)
	if err != nil { t.Fatal(err) }
	return p, root
}

func request(p *evaluator, method, target, host string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, target, nil)
	req.Host = host
	rec := httptest.NewRecorder()
	p.handler("127.0.0.1:8768").ServeHTTP(rec, req)
	return rec
}

func TestVerifiedPackageAndMIME(t *testing.T) {
	p, _ := fixture(t)
	for _, name := range []string{"/", "/index.html", "/engine/test.js?v=source-matched", "/manifest.webmanifest", "/" + manifestName} {
		rec := request(p, http.MethodGet, "http://127.0.0.1:8768"+name, "127.0.0.1:8768")
		if rec.Code != http.StatusOK || rec.Body.Len() == 0 { t.Fatalf("%s: %d %s", name, rec.Code, rec.Body.String()) }
		if rec.Header().Get("Cache-Control") != "no-store" { t.Fatal("stale cache can conceal source identity") }
	}
	rec := request(p, http.MethodGet, "http://127.0.0.1:8768/engine/test.js", "127.0.0.1:8768")
	if !strings.HasPrefix(rec.Header().Get("Content-Type"), "text/javascript") { t.Fatal("incorrect JavaScript MIME") }
	rec = request(p, http.MethodGet, "http://127.0.0.1:8768/manifest.webmanifest", "127.0.0.1:8768")
	if !strings.HasPrefix(rec.Header().Get("Content-Type"), "application/manifest+json") { t.Fatal("incorrect manifest MIME") }
}

func TestTraversalAndUnlistedFilesFailClosed(t *testing.T) {
	p, root := fixture(t)
	if err := os.WriteFile(filepath.Join(root, "private.txt"), []byte("unlisted"), 0644); err != nil { t.Fatal(err) }
	for _, name := range []string{"/../private.txt", "/%2e%2e/private.txt", "/engine%5ctest.js", "/engine//test.js", "/engine/./test.js", "/engine/test.js.", "/%00"} {
		rec := request(p, http.MethodGet, "http://127.0.0.1:8768"+name, "127.0.0.1:8768")
		if rec.Code < 400 { t.Fatalf("unsafe path admitted: %s status %d", name, rec.Code) }
	}
	for _, name := range []string{"/private.txt", "/.git/config", "/engine/"} {
		rec := request(p, http.MethodGet, "http://127.0.0.1:8768"+name, "127.0.0.1:8768")
		if rec.Code < 400 { t.Fatalf("unlisted resource exposed: %s", name) }
	}
}

func TestOnlyReadMethodsAndOwnLoopbackHost(t *testing.T) {
	p, _ := fixture(t)
	for _, host := range []string{"example.org", "localhost:8768", "127.0.0.1:8769", "127.0.0.1:8768.evil"} {
		if rec := request(p, http.MethodGet, "http://127.0.0.1:8768/index.html", host); rec.Code != http.StatusForbidden { t.Fatalf("foreign Host accepted: %s", host) }
	}
	for _, method := range []string{"POST", "PUT", "DELETE"} {
		if rec := request(p, method, "http://127.0.0.1:8768/index.html", "127.0.0.1:8768"); rec.Code != http.StatusMethodNotAllowed { t.Fatalf("write method accepted: %s", method) }
	}
}

func TestHEADAndRangeKeepExactBytes(t *testing.T) {
	p, _ := fixture(t)
	rec := request(p, http.MethodHead, "http://127.0.0.1:8768/index.html", "127.0.0.1:8768")
	if rec.Code != http.StatusOK || rec.Body.Len() != 0 || rec.Header().Get("Content-Length") == "" { t.Fatal("HEAD contract invalid") }
	req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:8768/index.html", nil)
	req.Host = "127.0.0.1:8768"; req.Header.Set("Range", "bytes=0-3")
	rec = httptest.NewRecorder(); p.handler(req.Host).ServeHTTP(rec, req)
	if rec.Code != http.StatusPartialContent || rec.Body.String() != "<!do" { t.Fatal("range bytes not exact") }
}

func TestChangedRuntimeRejectedBeforeAndAfterLaunch(t *testing.T) {
	p, root := fixture(t)
	if err := os.WriteFile(filepath.Join(root, "engine/test.js"), []byte("modified"), 0644); err != nil { t.Fatal(err) }
	if _, err := loadEvaluator(root); err == nil { t.Fatal("modified runtime passed package verification") }
	rec := request(p, http.MethodGet, "http://127.0.0.1:8768/engine/test.js", "127.0.0.1:8768")
	if rec.Code != http.StatusPreconditionFailed || strings.Contains(rec.Body.String(), "modified") { t.Fatal("changed content was served") }
}

func TestMissingCommitOrWrongManifestRejected(t *testing.T) {
	_, root := fixture(t)
	for _, body := range []string{"{}", "{\"schema\":\"steelmoth-native-evaluator/v1\",\"files\":{\"index.html\":\"bad\"},\"source\":{\"commit\":\"unknown\"}}"} {
		if err := os.WriteFile(filepath.Join(root, manifestName), []byte(body), 0644); err != nil { t.Fatal(err) }
		if _, err := loadEvaluator(root); err == nil { t.Fatal("unidentified package admitted") }
	}
}

func TestSymlinkSourceCannotEscapePackage(t *testing.T) {
	p, root := fixture(t)
	external := filepath.Join(t.TempDir(), "external.js")
	original := filepath.Join(root, "engine/test.js")
	payload, err := os.ReadFile(original); if err != nil { t.Fatal(err) }
	if err := os.WriteFile(external, payload, 0644); err != nil { t.Fatal(err) }
	if err := os.Remove(original); err != nil { t.Fatal(err) }
	if err := os.Symlink(external, original); err != nil { t.Skipf("symlink creation unavailable: %v", err) }
	if _, err := loadEvaluator(root); err == nil { t.Fatal("matching bytes through source symlink were admitted") }
	rec := request(p, http.MethodGet, "http://127.0.0.1:8768/engine/test.js", "127.0.0.1:8768")
	if rec.Code != http.StatusPreconditionFailed { t.Fatal("post-launch symlink escape admitted") }
}
