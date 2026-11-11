package persistence

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/petherin/onto/internal/domain/game"
)

// JSONWallet keeps a traveller's credit, pool bought and permits in a small
// JSON file of their own, beside the saved map.
type JSONWallet struct {
	path string
}

// NewJSONWallet returns a store for the wallet at path.
func NewJSONWallet(path string) *JSONWallet { return &JSONWallet{path: path} }

// Load reads the wallet: an empty one when there is no file yet.
func (w *JSONWallet) Load() (game.Wallet, error) {
	var out game.Wallet
	data, err := os.ReadFile(w.path)
	if errors.Is(err, fs.ErrNotExist) {
		return out, nil
	}
	if err != nil {
		return out, err
	}
	if err := json.Unmarshal(data, &out); err != nil {
		return game.Wallet{}, fmt.Errorf("read wallet %s: %w", w.path, err)
	}
	return out, nil
}

// Save writes the wallet, replacing the file whole.
func (w *JSONWallet) Save(wallet game.Wallet) error {
	data, err := json.MarshalIndent(wallet, "", "  ")
	if err != nil {
		return err
	}
	if dir := filepath.Dir(w.path); dir != "." && dir != "" {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return fmt.Errorf("create data directory %s: %w", dir, err)
		}
	}
	tmp := w.path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, w.path)
}
