# Onto — desktop client (Godot)

The game in 3D on your own computer, drawn by [Godot 4.7](https://godotengine.org)
(the .NET build, scripted in C#). Unlike the browser version it doesn't talk
to a server: the game itself is linked in as a native library (`libonto`,
built from `cmd/libonto`), and played a line at a time, as at the terminal.
Your game is saved on this computer, in Godot's user folder (on a Mac,
`~/Library/Application Support/Godot/app_userdata/Onto/`).

## Running it on a Mac

You need, once:

1. **Go** and the **Xcode command-line tools** (for the C compiler the
   library is built with): `xcode-select --install`.
2. The **.NET 8 SDK**: the macOS installer (Arm64 for Apple silicon) from
   [dotnet.microsoft.com/download/dotnet/8.0](https://dotnet.microsoft.com/download/dotnet/8.0).
3. **Godot 4.7.2, .NET**: the "Godot Engine - .NET" download for macOS from
   [godotengine.org/download](https://godotengine.org/download/macos/). The
   plain (non-.NET) Godot can't run C#.

Then, from the repo's root:

```bash
make godot
```

This builds the game into `clients/godot/bin/libonto.dylib`. Run it again
whenever the Go code changes.

Open Godot, choose **Import**, pick `clients/godot/project.godot`, and press
**Play** (▶, or ⌘B). Godot builds the C# the first time.

## Playing

| | |
|---|---|
| W A S D or the arrows | walk (shift hurries) |
| click, then the mouse | look round (Esc lets the mouse go) |
| Enter or / | type a command at the console: anything the terminal version takes (`help`, `look`, `journal`, `home`…) |
| F12 | save a screenshot (in the user folder's `screenshots/`) |

You arrive in the middle of a plaza, facing the **gates** to the places
nearby. The **rifts** round the sides lead into other realities, each in its
own colour; a rift you can't take yet is grey, and says why when you walk
into it. Steps back toward home's reality stand behind where you arrive.
Walk through a gate or a rift to go.

## How it's made

| | |
|---|---|
| `src/Native/OntoLibrary.cs` | the binding to libonto (P/Invoke): open, state, run a line, close |
| `src/Game/` | the game's state (the browser's JSON) and `OntoGame`, which plays it |
| `src/World/` | the place built from the state: `PlaceBuilder`, the `Portal`s (gates and rifts), the `Player`, and each reality's colours and light (`Realities`) |
| `src/Ui/Hud.cs` | where you are, what the game said, and the console |
| `src/Main.cs` | ties them together: plays a move when you walk into a portal |
| `tests/` | the binding played against the real library, without Godot (`make godot-test`) |

The moves on from each place (`Session.Ways`: each gate and rift, with the
command it runs and why it may be barred) come from the game itself
(`facade.WaySnapshot`), so the client only draws them.

`make godot-test` compiles the project's C# and runs the binding's tests (CI
does too); it needs only the .NET 8 SDK, not Godot. To see the client
without sitting at it, run Godot with `-- --shot=<file.png>` (and
`--play=<command>` to play a move first): it saves the view and quits.

## Next

The places are still simple: a plaza, houses and trees. The browser's world
(`internal/interface/web/static/world/build.js`) knows each kind of place,
the realities' visuals and much more; the plan is to move that description
into Go, so that both views build the same world from it.
