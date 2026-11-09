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

// JSONBests keeps personal bests (game.Best by quest key) in a small JSON
// file of their own, beside the saved map.
type JSONBests struct {
	path string
}

// NewJSONBests returns a store for personal bests at path.
func NewJSONBests(path string) *JSONBests { return &JSONBests{path: path} }

// Load reads the bests kept so far: an empty map when there is no file yet.
func (b *JSONBests) Load() (map[string]game.Best, error) {
	data, err := os.ReadFile(b.path)
	if errors.Is(err, fs.ErrNotExist) {
		return map[string]game.Best{}, nil
	}
	if err != nil {
		return nil, err
	}
	bests := map[string]game.Best{}
	if err := json.Unmarshal(data, &bests); err != nil {
		return nil, fmt.Errorf("read personal bests %s: %w", b.path, err)
	}
	return bests, nil
}

// Save writes the bests, replacing the file whole (written beside it first,
// then renamed, so a crash never leaves half a file).
func (b *JSONBests) Save(bests map[string]game.Best) error {
	data, err := json.MarshalIndent(bests, "", "  ")
	if err != nil {
		return err
	}
	if dir := filepath.Dir(b.path); dir != "." && dir != "" {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return fmt.Errorf("create data directory %s: %w", dir, err)
		}
	}
	tmp := b.path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, b.path)
}
