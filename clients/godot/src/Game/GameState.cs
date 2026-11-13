using System.Collections.Generic;
using System.Text.Json;

namespace Onto.Game;

/// <summary>
/// The game as the library reports it after each line: the same JSON the
/// browser gets (internal/interface/native State), of which the client reads
/// what it draws.
/// </summary>
public sealed class GameState
{
    static readonly JsonSerializerOptions Options = new() { PropertyNameCaseInsensitive = true };

    /// <summary>How the place reads, as 'look' says it.</summary>
    public string Look { get; set; } = "";
    /// <summary>What the last line did, as the game says it.</summary>
    public string Response { get; set; } = "";
    /// <summary>The game is waiting for 'home' to be confirmed.</summary>
    public bool AwaitingHomeConfirm { get; set; }
    public Session Session { get; set; } = new();
    /// <summary>Set when the library refused (it is closed, or failed).</summary>
    public string? Error { get; set; }

    /// <summary>Parse reads the library's JSON.</summary>
    public static GameState Parse(string json) =>
        JsonSerializer.Deserialize<GameState>(json, Options) ?? new GameState { Error = "no state" };
}

/// <summary>Where the traveller is and how they stand.</summary>
public sealed class Session
{
    public string Location { get; set; } = "";
    public string Place { get; set; } = "";
    public string OntoAddress { get; set; } = "";
    public string ShortOntoAddress { get; set; } = "";
    public string Mathematics { get; set; } = "";
    public string Universe { get; set; } = "";
    public string HubbleVolume { get; set; } = "";
    public string Quantum { get; set; } = "";
    public int Simulation { get; set; }
    public int Consensus { get; set; }
    public string Observer { get; set; } = "";
    public string City { get; set; } = "";

    public bool HasEnergy { get; set; }
    public double Energy { get; set; }
    public double EnergyMax { get; set; }
    public bool HasTarget { get; set; }
    public string TargetShortAddress { get; set; } = "";
    public int ObjectivesDone { get; set; }
    public int ObjectiveCount { get; set; }
    public string Carrying { get; set; } = "";
    public bool Won { get; set; }
    public string Rank { get; set; } = "";

    /// <summary>The moves on from here.</summary>
    public List<Way> Ways { get; set; } = [];
    /// <summary>How the place reads from inside its reality.</summary>
    public List<SceneNote> Scene { get; set; } = [];
}

/// <summary>
/// One move on from here (facade.WaySnapshot): a gate to a neighbouring
/// place, a rift into another reality, or a step back toward home's.
/// </summary>
public sealed class Way
{
    /// <summary>The line that makes the move (for an Ask way, its start).</summary>
    public string Command { get; set; } = "";
    /// <summary>"travel", "reality" or "back".</summary>
    public string Kind { get; set; } = "";
    /// <summary>The travel mode, or the reality axis.</summary>
    public string Mode { get; set; } = "";
    public string Label { get; set; } = "";
    public string To { get; set; } = "";
    public double Cost { get; set; }
    /// <summary>The move needs more said (which observer to see as).</summary>
    public bool Ask { get; set; }
    /// <summary>Why the move can't be made yet ("" when it can).</summary>
    public string Barred { get; set; } = "";
}

/// <summary>A note on how the place reads in its reality.</summary>
public sealed class SceneNote
{
    /// <summary>The axis it is about ("quantum", "simulation"...).</summary>
    public string Mode { get; set; } = "";
    public string Label { get; set; } = "";
    public string Text { get; set; } = "";
    /// <summary>What it looks like ("sky-grid", "heat-shimmer"...).</summary>
    public List<string> Visuals { get; set; } = [];
}
