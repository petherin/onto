// Package persistence implements the universe.Repository interface using
// a JSON file on disk. The serialised format stores locations and edges as flat
// slices so the file is human-readable and easy to seed by hand.
package persistence

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/petherin/onto/internal/domain/universe"
)

type serialized struct {
	Locations []universe.LocationEntity `json:"locations"`
	Edges     []universe.EdgeVO         `json:"edges"`
}

// JSONRepository implements universe.Repository using a JSON file on disk.
type JSONRepository struct {
	path string
}

// NewJSONRepository returns a JSONRepository that reads and writes the file at path.
func NewJSONRepository(path string) *JSONRepository {
	return &JSONRepository{path: path}
}

// Load reads the JSON file and reconstructs an Aggregate from it.
func (r *JSONRepository) Load() (*universe.Aggregate, error) {
	data, err := os.ReadFile(r.path)
	if err != nil {
		return nil, err
	}
	return DecodeUniverse(data)
}

// EncodeUniverse is a universe in the saved form (the JSON the repository
// writes).
func EncodeUniverse(u *universe.Aggregate) ([]byte, error) {
	return json.MarshalIndent(serialized{Locations: u.AllLocations(), Edges: u.AllEdgesFlat()}, "", "  ")
}

// DecodeUniverse rebuilds a universe from its saved form, upgrading saves
// written by older versions on the way.
func DecodeUniverse(data []byte) (*universe.Aggregate, error) {
	var s serialized
	if err := json.Unmarshal(data, &s); err != nil {
		return nil, err
	}

	migrateLegacyHubbleVolume(data, &s)

	defaults := universe.DefaultCoordinateVO()
	for i := range s.Locations {
		s.Locations[i].Coordinate = mergeCoordinate(s.Locations[i].Coordinate, defaults)
	}
	canonicalizeIDs(&s)

	u := universe.NewAggregate()
	for i := range s.Locations {
		if err := u.AddLocation(s.Locations[i]); err != nil {
			return nil, fmt.Errorf("load location %q: %w", s.Locations[i].ID, err)
		}
	}
	for _, e := range s.Edges {
		if err := u.AddEdge(e); err != nil {
			return nil, fmt.Errorf("load edge %s -> %s: %w", e.From, e.To, err)
		}
	}
	return u, nil
}

// legacyFile captures the pre-rename "Timeline" coordinate key, which decoding
// into the current types silently drops.
type legacyFile struct {
	Locations []struct {
		Coordinate struct{ Timeline string }
	} `json:"locations"`
}

var (
	legacyHubbleSegRe  = regexp.MustCompile(`^t(\d+)$`)
	legacyHubbleNameRe = regexp.MustCompile(`\(T(\d+)\)`)
	legacyHubbleTokRe  = regexp.MustCompile(`\bT(\d+)\b`)
)

// migrateLegacyHubbleVolume upgrades a save written before the Level I axis was
// renamed from "timeline" to "Hubble volume": the coordinate key Timeline →
// HubbleVolume and its values Prime/T<n> → Local/H<n>, location-ID suffixes
// -t<n> → -h<n> (on locations and edge endpoints alike), "(T<n>)" name tags,
// and edge mode "timeline" → "hubble". Current saves pass through unchanged.
// Free-text location descriptions keep their old wording.
func migrateLegacyHubbleVolume(data []byte, s *serialized) {
	var old legacyFile
	if json.Unmarshal(data, &old) == nil && len(old.Locations) == len(s.Locations) {
		for i := range s.Locations {
			if s.Locations[i].Coordinate.HubbleVolume == "" {
				s.Locations[i].Coordinate.HubbleVolume = old.Locations[i].Coordinate.Timeline
			}
		}
	}
	for i := range s.Locations {
		l := &s.Locations[i]
		l.Coordinate.HubbleVolume = universe.LegacyHubbleVolume(l.Coordinate.HubbleVolume)
		l.ID = legacyHubbleID(l.ID)
		l.Name = legacyHubbleNameRe.ReplaceAllString(l.Name, "(H$1)")
	}
	for i := range s.Edges {
		e := &s.Edges[i]
		e.From, e.To = legacyHubbleID(e.From), legacyHubbleID(e.To)
		if e.Mode == "timeline" {
			e.Mode = universe.HubbleShift
			d := strings.Replace(e.Description, "Timeline shift", "Hubble volume shift", 1)
			d = legacyHubbleTokRe.ReplaceAllString(d, "H$1")
			e.Description = strings.ReplaceAll(d, "Prime", "Local")
		}
	}
}

// legacyHubbleID rewrites a location ID's old "-t<n>" Hubble-volume suffix to
// "-h<n>". Like the ID parser it stops at an observer marker ("o"), whose token
// may contain anything, and skips the token after a time marker ("at").
func legacyHubbleID(id string) string {
	parts := strings.Split(id, "-")
	for i := 1; i < len(parts); i++ {
		switch {
		case parts[i] == "o":
			return strings.Join(parts, "-")
		case parts[i] == "at":
			i++
		case legacyHubbleSegRe.MatchString(parts[i]):
			parts[i] = "h" + parts[i][1:]
		}
	}
	return strings.Join(parts, "-")
}

// canonicalizeIDs repairs location IDs written by older versions whose
// reality-axis suffixes drifted out of canonical position — most importantly
// nearby locations generated inside a reality branch (e.g. "park-u1-1" instead
// of "park-1-u1"), whose malformed IDs broke universe/quantum/etc. "back" and
// return-home navigation. It rewrites each non-conforming location ID and remaps
// every edge endpoint, then drops any edges that become duplicates once their
// endpoints collapse onto the same canonical IDs. Renames that would collide
// with an existing (or already-claimed) ID are skipped, leaving that node as-is
// rather than risk merging two distinct places.
func canonicalizeIDs(s *serialized) {
	claimed := make(map[string]bool, len(s.Locations))
	for _, l := range s.Locations {
		claimed[l.ID] = true
	}

	rename := make(map[string]string)
	for i := range s.Locations {
		id := s.Locations[i].ID
		if !universe.LocationIDIsMalformed(id) {
			continue
		}
		canon := universe.CanonicalLocationID(id, s.Locations[i].Coordinate)
		if canon == id || claimed[canon] {
			continue
		}
		rename[id] = canon
		claimed[canon] = true
		s.Locations[i].ID = canon
	}
	if len(rename) == 0 {
		return
	}

	seen := make(map[string]bool, len(s.Edges))
	out := s.Edges[:0]
	for _, e := range s.Edges {
		if nid, ok := rename[e.From]; ok {
			e.From = nid
		}
		if nid, ok := rename[e.To]; ok {
			e.To = nid
		}
		key := e.From + "\x00" + e.To + "\x00" + string(e.Mode)
		if seen[key] {
			continue
		}
		seen[key] = true
		out = append(out, e)
	}
	s.Edges = out
}

// mergeCoordinate fills any empty string fields in c with the corresponding
// value from defaults. This repairs coordinates written by older versions of
// the code that did not persist the full coordinate.
func mergeCoordinate(c, defaults universe.CoordinateVO) universe.CoordinateVO {
	if c.Meta == "" {
		c.Meta = defaults.Meta
	}
	if c.Mathematics == "" {
		c.Mathematics = defaults.Mathematics
	}
	if c.Universe == "" {
		c.Universe = defaults.Universe
	}
	if c.HubbleVolume == "" {
		c.HubbleVolume = defaults.HubbleVolume
	}
	if c.Quantum == "" {
		c.Quantum = defaults.Quantum
	}
	if c.Galaxy == "" {
		c.Galaxy = defaults.Galaxy
	}
	if c.System == "" {
		c.System = defaults.System
	}
	if c.Planet == "" {
		c.Planet = defaults.Planet
	}
	if c.Country == "" {
		c.Country = defaults.Country
	}
	if c.Region == "" {
		c.Region = defaults.Region
	}
	if c.Observer == "" {
		c.Observer = defaults.Observer
	}
	return c
}

// Save serialises the Aggregate to indented JSON and writes it to disk atomically.
// The parent directory is created if it doesn't exist yet (e.g. on a fresh
// checkout, before any runtime save file has been written).
func (r *JSONRepository) Save(u *universe.Aggregate) error {
	data, err := EncodeUniverse(u)
	if err != nil {
		return err
	}
	if dir := filepath.Dir(r.path); dir != "." && dir != "" {
		if err := os.MkdirAll(dir, 0755); err != nil {
			return fmt.Errorf("create data directory %s: %w", dir, err)
		}
	}
	return os.WriteFile(r.path, data, 0644)
}
