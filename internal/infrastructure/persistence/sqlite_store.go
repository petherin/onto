package persistence

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "modernc.org/sqlite" // the database/sql driver, pure Go (no cgo)

	"github.com/petherin/onto/internal/domain/game"
	"github.com/petherin/onto/internal/domain/universe"
)

// Store keeps every player's progress in one SQLite database: who the
// players are (an id each, kept in their browser's cookie, and a recovery
// code to carry on from another device) and, for each, their saved data by
// kind (the game in progress, the map they have grown, their personal
// bests, the moves they have learned, their field journal).
type Store struct {
	db  *sql.DB
	now func() time.Time
}

// The kinds of a player's saved data.
const (
	KindGame     = "game"
	KindUniverse = "universe"
	KindBests    = "bests"
	KindUnlocks  = "unlocks"
	KindWallet   = "wallet"
	KindJournal  = "journal"
)

// OpenStore opens (creating if need be) the database at path.
func OpenStore(path string) (*Store, error) {
	if dir := filepath.Dir(path); dir != "." && dir != "" {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return nil, fmt.Errorf("create data directory %s: %w", dir, err)
		}
	}
	db, err := sql.Open("sqlite", "file:"+path+"?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=foreign_keys(1)")
	if err != nil {
		return nil, err
	}
	// One connection: SQLite writes one at a time anyway, and this keeps
	// every write in order.
	db.SetMaxOpenConns(1)
	for _, stmt := range []string{
		`CREATE TABLE IF NOT EXISTS players (
			id      TEXT PRIMARY KEY,
			code    TEXT NOT NULL UNIQUE,
			created INTEGER NOT NULL,
			seen    INTEGER NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS data (
			player  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
			kind    TEXT NOT NULL,
			value   BLOB NOT NULL,
			updated INTEGER NOT NULL,
			PRIMARY KEY (player, kind)
		)`,
	} {
		if _, err := db.Exec(stmt); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("prepare database %s: %w", path, err)
		}
	}
	return &Store{db: db, now: time.Now}, nil
}

// Close closes the database.
func (s *Store) Close() error { return s.db.Close() }

// codeAlphabet spells recovery codes: no 0/O, 1/I/L, to read and type easily.
const codeAlphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"

func randomID() (string, error) {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

func randomCode() (string, error) {
	b := make([]byte, 10)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	out := make([]byte, 0, 11)
	for i, c := range b {
		if i == 5 {
			out = append(out, '-')
		}
		out = append(out, codeAlphabet[int(c)%len(codeAlphabet)])
	}
	return string(out), nil
}

// NewPlayer makes a new player: their id (secret, for their cookie) and
// recovery code (to tell them).
func (s *Store) NewPlayer() (id, code string, err error) {
	for attempt := 0; attempt < 5; attempt++ {
		if id, err = randomID(); err != nil {
			return "", "", err
		}
		if code, err = randomCode(); err != nil {
			return "", "", err
		}
		now := s.now().Unix()
		_, err = s.db.Exec(`INSERT INTO players (id, code, created, seen) VALUES (?, ?, ?, ?)`, id, code, now, now)
		if err == nil {
			return id, code, nil
		}
	}
	return "", "", fmt.Errorf("new player: %w", err)
}

// Known reports whether id is a player's, marking them seen.
func (s *Store) Known(id string) bool {
	if id == "" {
		return false
	}
	res, err := s.db.Exec(`UPDATE players SET seen = ? WHERE id = ?`, s.now().Unix(), id)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	return n == 1
}

// Code is a player's recovery code.
func (s *Store) Code(id string) (string, error) {
	var code string
	err := s.db.QueryRow(`SELECT code FROM players WHERE id = ?`, id).Scan(&code)
	return code, err
}

// Claim is the player whose recovery code is code (ignoring case, spaces and
// dashes), if there is one.
func (s *Store) Claim(code string) (string, bool) {
	clean := strings.Map(func(r rune) rune {
		if r == '-' || r == ' ' {
			return -1
		}
		return r
	}, strings.ToUpper(strings.TrimSpace(code)))
	if len(clean) != 10 {
		return "", false
	}
	var id string
	if err := s.db.QueryRow(`SELECT id FROM players WHERE code = ?`, clean[:5]+"-"+clean[5:]).Scan(&id); err != nil {
		return "", false
	}
	return id, s.Known(id)
}

// Forget removes the players not seen since before, with everything they
// kept; it returns how many.
func (s *Store) Forget(before time.Time) (int, error) {
	res, err := s.db.Exec(`DELETE FROM players WHERE seen < ?`, before.Unix())
	if err != nil {
		return 0, err
	}
	n, err := res.RowsAffected()
	return int(n), err
}

// Players is how many players there are.
func (s *Store) Players() (int, error) {
	var n int
	err := s.db.QueryRow(`SELECT COUNT(*) FROM players`).Scan(&n)
	return n, err
}

// get reads one kind of a player's data (ok=false for none yet).
func (s *Store) get(player, kind string) ([]byte, bool, error) {
	var value []byte
	err := s.db.QueryRow(`SELECT value FROM data WHERE player = ? AND kind = ?`, player, kind).Scan(&value)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, false, nil
	}
	return value, err == nil, err
}

// put writes one kind of a player's data.
func (s *Store) put(player, kind string, value []byte) error {
	_, err := s.db.Exec(`INSERT INTO data (player, kind, value, updated) VALUES (?, ?, ?, ?)
		ON CONFLICT (player, kind) DO UPDATE SET value = excluded.value, updated = excluded.updated`,
		player, kind, value, s.now().Unix())
	return err
}

// Player is one player's corner of the store: their saved data, by kind,
// through the stores the application asks for.
func (s *Store) Player(id string) *PlayerStore { return &PlayerStore{s: s, id: id} }

// PlayerStore is one player's saved data.
type PlayerStore struct {
	s  *Store
	id string
}

// Get reads one kind of the player's data as JSON into v; ok=false for none
// yet.
func (p *PlayerStore) Get(kind string, v any) (bool, error) {
	data, ok, err := p.s.get(p.id, kind)
	if err != nil || !ok {
		return false, err
	}
	return true, json.Unmarshal(data, v)
}

// Put writes one kind of the player's data, v, as JSON.
func (p *PlayerStore) Put(kind string, v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return p.s.put(p.id, kind, data)
}

// Universe keeps the player's map (universe.Repository).
func (p *PlayerStore) Universe() universe.Repository { return playerUniverse{p} }

// Bests keeps the player's personal bests.
func (p *PlayerStore) Bests() PlayerBests { return PlayerBests{p} }

// Unlocks keeps the moves the player has learned.
func (p *PlayerStore) Unlocks() PlayerUnlocks { return PlayerUnlocks{p} }

// Wallet keeps the player's credit, pool bought and permits.
func (p *PlayerStore) Wallet() PlayerWallet { return PlayerWallet{p} }

// Journal keeps the player's field journal.
func (p *PlayerStore) Journal() PlayerJournal { return PlayerJournal{p} }

type playerUniverse struct{ p *PlayerStore }

// errNoMap is a player who has grown no map yet: the caller starts them on
// the starter map.
var errNoMap = errors.New("no saved map")

// IsNoMap reports whether err says a player has no saved map yet.
func IsNoMap(err error) bool { return errors.Is(err, errNoMap) }

// Load returns the player's saved map (an error IsNoMap reports for none).
func (u playerUniverse) Load() (*universe.Aggregate, error) {
	data, ok, err := u.p.s.get(u.p.id, KindUniverse)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, errNoMap
	}
	return DecodeUniverse(data)
}

// Save keeps a as the player's map.
func (u playerUniverse) Save(a *universe.Aggregate) error {
	data, err := EncodeUniverse(a)
	if err != nil {
		return err
	}
	return u.p.s.put(u.p.id, KindUniverse, data)
}

// PlayerBests keeps a player's personal bests.
type PlayerBests struct{ p *PlayerStore }

// Load reads them (none yet: an empty map).
func (b PlayerBests) Load() (map[string]game.Best, error) {
	out := map[string]game.Best{}
	_, err := b.p.Get(KindBests, &out)
	return out, err
}

// Save writes them.
func (b PlayerBests) Save(bests map[string]game.Best) error { return b.p.Put(KindBests, bests) }

// PlayerUnlocks keeps the moves a player has learned.
type PlayerUnlocks struct{ p *PlayerStore }

// Load reads them (none yet: none).
func (u PlayerUnlocks) Load() ([]universe.TravelModeVO, error) {
	var out []universe.TravelModeVO
	_, err := u.p.Get(KindUnlocks, &out)
	return out, err
}

// Save writes them.
func (u PlayerUnlocks) Save(modes []universe.TravelModeVO) error { return u.p.Put(KindUnlocks, modes) }

// PlayerWallet keeps a player's wallet.
type PlayerWallet struct{ p *PlayerStore }

// Load reads it (none yet: an empty one).
func (w PlayerWallet) Load() (game.Wallet, error) {
	var out game.Wallet
	_, err := w.p.Get(KindWallet, &out)
	return out, err
}

// Save writes it.
func (w PlayerWallet) Save(wallet game.Wallet) error { return w.p.Put(KindWallet, wallet) }

// PlayerJournal keeps a player's field journal.
type PlayerJournal struct{ p *PlayerStore }

// Load reads it (none yet: an empty one).
func (j PlayerJournal) Load() (game.Journal, error) {
	var out game.Journal
	_, err := j.p.Get(KindJournal, &out)
	return out, err
}

// Save writes it.
func (j PlayerJournal) Save(journal game.Journal) error { return j.p.Put(KindJournal, journal) }
