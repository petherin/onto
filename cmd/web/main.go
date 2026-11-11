// Package main is the Composition Root for the Onto web server. It assembles
// infrastructure and domain via the bootstrap layer, then delegates to the web
// delivery mechanism. The listen address can be overridden with ONTO_WEB_ADDR
// (default ":8090").
//
// Each player has a game of their own, kept in a database (ONTO_DB_FILE, by
// default onto.db beside ONTO_DATA_FILE). ONTO_SHARED_GAME=1 serves one game
// shared by everyone instead, kept in ONTO_DATA_FILE, as the server once did.
package main

import (
	"log"
	"os"
	"strings"

	"github.com/petherin/onto/internal/application/facade"
	"github.com/petherin/onto/internal/bootstrap"
	"github.com/petherin/onto/internal/domain/navigation"
	"github.com/petherin/onto/internal/domain/universe"
	"github.com/petherin/onto/internal/interface/web"
)

const defaultAddr = ":8090"

func main() {
	cfg := bootstrap.DefaultConfig()
	addr := os.Getenv("ONTO_WEB_ADDR")
	if addr == "" {
		addr = defaultAddr
	}

	switch strings.ToLower(strings.TrimSpace(os.Getenv("ONTO_SHARED_GAME"))) {
	case "1", "true", "on", "yes":
		runShared(cfg, addr)
		return
	}
	lobby, err := bootstrap.NewLobby(cfg)
	if err != nil {
		log.Fatal(err)
	}
	defer func() {
		if err := lobby.Close(); err != nil {
			log.Print(err)
		}
	}()
	log.Printf("Each player has their own game, kept in %s", cfg.DBFile)
	if err := web.RunPlayers(lobby, addr); err != nil {
		log.Print(err)
	}
}

// runShared serves one game shared by every visitor.
func runShared(cfg bootstrap.Config, addr string) {
	state, err := bootstrap.Bootstrap(cfg)
	if err != nil {
		log.Fatal(err)
	}
	a, err := facade.New(
		state.Universe,
		state.Repo,
		state.StartID,
		navigation.NewBFSPathfinder(),
		universe.NewClusterLocationGenerator(),
		bootstrap.AppOptions(cfg, state)...,
	)
	if err != nil {
		log.Fatal(err)
	}
	if err := web.Run(a, addr); err != nil {
		log.Fatal(err)
	}
}
