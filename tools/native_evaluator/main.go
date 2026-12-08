// Steel Moth portable evaluator host. Standard library only; no install,
// elevation, external network service, or global execution-policy changes.
package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"mime"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

const manifestName = "EVALUATOR_SOURCE.json"

// encoding/json matches the lower-case manifest keys case-insensitively.
type manifest struct {
	Schema string
	Files  map[string]string
	Source struct {
		Commit string
		Tree   string
	}
}

type evaluator struct {
	root     string
	manifest manifest
	raw      []byte
}

func digest(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func safeName(name string) bool {
	if name == "" || strings.ContainsAny(name, "\\:\x00") || strings.HasPrefix(name, "/") || path.Clean(name) != name {
		return false
	}
	for _, part := range strings.Split(name, "/") {
		if part == "" || part == "." || part == ".." || strings.TrimRight(part, " .") != part {
			return false
		}
	}
	return true
}

func regularFile(root, name string) (string, error) {
	if !safeName(name) {
		return "", errors.New("noncanonical package path")
	}
	current := root
	parts := strings.Split(name, "/")
	for i, part := range parts {
		current = filepath.Join(current, part)
		info, err := os.Lstat(current)
		if err != nil {
			return "", err
		}
		if info.Mode()&os.ModeSymlink != 0 {
			return "", errors.New("package links are not allowed")
		}
		if i < len(parts)-1 && !info.IsDir() || i == len(parts)-1 && !info.Mode().IsRegular() {
			return "", errors.New("package member is not a regular file")
		}
	}
	resolved, err := filepath.EvalSymlinks(current)
	if err != nil {
		return "", err
	}
	rel, err := filepath.Rel(root, resolved)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) || filepath.IsAbs(rel) {
		return "", errors.New("package member escapes root")
	}
	return current, nil
}

func loadEvaluator(root string) (*evaluator, error) {
	root, err := filepath.Abs(root)
	if err != nil {
		return nil, err
	}
	root, err = filepath.EvalSymlinks(root)
	if err != nil {
		return nil, err
	}
	manifestPath, err := regularFile(root, manifestName)
	if err != nil {
		return nil, fmt.Errorf("extract the complete evaluator ZIP first: %w", err)
	}
	info, err := os.Stat(manifestPath)
	if err != nil || info.Size() > 2<<20 {
		return nil, errors.New("invalid or oversized source manifest")
	}
	raw, err := os.ReadFile(manifestPath)
	if err != nil {
		return nil, err
	}
	p := &evaluator{root: root, raw: raw}
	if err := json.Unmarshal(raw, &p.manifest); err != nil {
		return nil, err
	}
	if p.manifest.Schema != "steelmoth-native-evaluator/v1" || len(p.manifest.Files) == 0 || p.manifest.Files["index.html"] == "" {
		return nil, errors.New("source-matched evaluator manifest required")
	}
	if _, err := hex.DecodeString(p.manifest.Source.Commit); err != nil || len(p.manifest.Source.Commit) != 40 {
		return nil, errors.New("exact source commit missing from evaluator manifest")
	}
	for name, expected := range p.manifest.Files {
		if _, err := hex.DecodeString(expected); err != nil || len(expected) != 64 {
			return nil, fmt.Errorf("invalid SHA-256 for %s", name)
		}
		file, err := regularFile(root, name)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", name, err)
		}
		data, err := os.ReadFile(file)
		if err != nil || digest(data) != expected {
			return nil, fmt.Errorf("source hash mismatch: %s; extract the ZIP again", name)
		}
	}
	return p, nil
}

func contentType(name string) string {
	switch strings.ToLower(path.Ext(name)) {
	case ".js", ".mjs":
		return "text/javascript; charset=utf-8"
	case ".json":
		return "application/json; charset=utf-8"
	case ".webmanifest":
		return "application/manifest+json; charset=utf-8"
	case ".wasm":
		return "application/wasm"
	case ".md", ".txt":
		return "text/plain; charset=utf-8"
	default:
		if value := mime.TypeByExtension(path.Ext(name)); value != "" {
			return value
		}
		return "application/octet-stream"
	}
}

func (p *evaluator) handler(authority string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if r.Host != authority {
			http.Error(w, "This evaluator serves its loopback origin only.", http.StatusForbidden)
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "Read-only evaluator.", http.StatusMethodNotAllowed)
			return
		}
		name := strings.TrimPrefix(r.URL.Path, "/")
		if name == "" {
			name = "evaluator.html"
		}
		if !safeName(name) {
			http.Error(w, "Invalid package path.", http.StatusBadRequest)
			return
		}
		var data []byte
		if name == manifestName {
			data = p.raw
		} else {
			expected, exists := p.manifest.Files[name]
			if !exists {
				http.NotFound(w, r)
				return
			}
			file, err := regularFile(p.root, name)
			if err != nil {
				http.Error(w, "Package file unavailable.", http.StatusPreconditionFailed)
				return
			}
			data, err = os.ReadFile(file)
			if err != nil || digest(data) != expected {
				http.Error(w, "Package file changed after source verification.", http.StatusPreconditionFailed)
				return
			}
		}
		w.Header().Set("Content-Type", contentType(name))
		http.ServeContent(w, r, name, time.Time{}, bytes.NewReader(data))
	})
}

func openBrowser(url string) error {
	switch runtime.GOOS {
	case "windows":
		return exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
	case "darwin":
		return exec.Command("open", url).Start()
	default:
		return exec.Command("xdg-open", url).Start()
	}
}

func run() error {
	executable, err := os.Executable()
	if err != nil {
		return err
	}
	root := flag.String("root", filepath.Dir(executable), "extracted evaluator directory")
	backend := flag.String("backend", "webgpu", "webgpu, webgl2, auto, or menu")
	port := flag.Int("port", 8768, "loopback port; 0 asks the OS for an unused port")
	noBrowser := flag.Bool("no-browser", false, "print the URL without opening a browser")
	verifyOnly := flag.Bool("verify-only", false, "verify the complete exact-source manifest and exit")
	flag.Parse()
	if *backend != "webgpu" && *backend != "webgl2" && *backend != "auto" && *backend != "menu" || *port < 0 || *port > 65535 {
		return errors.New("invalid backend or port")
	}
	log.Print("Verifying extracted evaluator files...")
	p, err := loadEvaluator(*root)
	if err != nil {
		return err
	}
	log.Printf("Verified %d files; source %s; Draft/HOLD.", len(p.manifest.Files), p.manifest.Source.Commit)
	if *verifyOnly {
		return nil
	}
	listener, err := net.Listen("tcp4", fmt.Sprintf("127.0.0.1:%d", *port))
	if err != nil && *port == 8768 {
		// Do not attach to an unknown pre-existing local service.
		listener, err = net.Listen("tcp4", "127.0.0.1:0")
		if err == nil {
			log.Print("Default port is occupied; using a separate local origin for this run.")
		}
	}
	if err != nil {
		return err
	}
	defer listener.Close()
	authority := listener.Addr().String()
	url := "http://" + authority + "/index.html?rendererBackend=" + *backend
	if *backend == "menu" {
		url = "http://" + authority + "/evaluator.html"
	}
	server := &http.Server{Handler: p.handler(authority), ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout: 15 * time.Second, WriteTimeout: 30 * time.Second,
		IdleTimeout: 5 * time.Second, MaxHeaderBytes: 16 << 10}
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt)
	defer signal.Stop(stop)
	go func() { <-stop; _ = server.Close() }()
	fmt.Printf("\nThe Small Machine at the Edge of Night\n%s\n\nWASD / arrows: move. Mouse: aim. Space / E: pulse. G: graphics.\nClose this window or press Ctrl+C to stop the local server.\n\n", url)
	if !*noBrowser {
		if err := openBrowser(url); err != nil {
			log.Printf("Open the printed URL in your browser: %v", err)
		}
	}
	err = server.Serve(listener)
	if errors.Is(err, http.ErrServerClosed) || errors.Is(err, net.ErrClosed) || errors.Is(err, io.EOF) {
		return nil
	}
	return err
}

func main() {
	if err := run(); err != nil {
		log.Print("Evaluator could not start: ", err)
		os.Exit(1)
	}
}
