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

// JSONJournal keeps the field journal and achievements in a small JSON file
// of their own, beside the saved map.
type JSONJournal struct {
	path string
}

// NewJSONJournal returns a store for the field journal at path.
func NewJSONJournal(path string) *JSONJournal { return &JSONJournal{path: path} }

// Load reads the journal: an empty one when there is no file yet.
func (j *JSONJournal) Load() (game.Journal, error) {
	var out game.Journal
	data, err := os.ReadFile(j.path)
	if errors.Is(err, fs.ErrNotExist) {
		return out, nil
	}
	if err != nil {
		return out, err
	}
	if err := json.Unmarshal(data, &out); err != nil {
		return game.Journal{}, fmt.Errorf("read field journal %s: %w", j.path, err)
	}
	return out, nil
}

// Save writes the journal, replacing the file whole.
func (j *JSONJournal) Save(journal game.Journal) error {
	data, err := json.MarshalIndent(journal, "", "  ")
	if err != nil {
		return err
	}
	if dir := filepath.Dir(j.path); dir != "." && dir != "" {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return fmt.Errorf("create data directory %s: %w", dir, err)
		}
	}
	tmp := j.path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, j.path)
}
