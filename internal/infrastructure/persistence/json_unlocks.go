package persistence

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/petherin/onto/internal/domain/universe"
)

// JSONUnlocks keeps the reality moves a traveller has learned in a small
// JSON file of their own, beside the saved map.
type JSONUnlocks struct {
	path string
}

// NewJSONUnlocks returns a store for learned moves at path.
func NewJSONUnlocks(path string) *JSONUnlocks { return &JSONUnlocks{path: path} }

// Load reads the moves learned so far: none when there is no file yet.
func (u *JSONUnlocks) Load() ([]universe.TravelModeVO, error) {
	data, err := os.ReadFile(u.path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var modes []universe.TravelModeVO
	if err := json.Unmarshal(data, &modes); err != nil {
		return nil, fmt.Errorf("read learned moves %s: %w", u.path, err)
	}
	return modes, nil
}

// Save writes the moves learned, replacing the file whole.
func (u *JSONUnlocks) Save(modes []universe.TravelModeVO) error {
	data, err := json.MarshalIndent(modes, "", "  ")
	if err != nil {
		return err
	}
	if dir := filepath.Dir(u.path); dir != "." && dir != "" {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return fmt.Errorf("create data directory %s: %w", dir, err)
		}
	}
	tmp := u.path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, u.path)
}
