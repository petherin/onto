using System;
using Onto.Native;

namespace Onto.Game;

/// <summary>
/// The traveller's game, played in-process through libonto: opened from a
/// save folder, a line at a time, saved after every line.
/// </summary>
public sealed class OntoGame : IDisposable
{
    bool _open;

    OntoGame() => _open = true;

    /// <summary>Opens the game saved in dir, or starts one there.</summary>
    public static OntoGame Open(string dir)
    {
        var opened = GameState.Parse(OntoLibrary.Open(dir));
        if (opened.Error is { } err) throw new InvalidOperationException(err);
        return new OntoGame();
    }

    /// <summary>The game as it stands.</summary>
    public GameState State() => Checked(OntoLibrary.State());

    /// <summary>Plays one line, as typed at the game's prompt.</summary>
    public GameState Run(string line) => Checked(OntoLibrary.Run(line));

    static GameState Checked(string json)
    {
        var state = GameState.Parse(json);
        if (state.Error is { } err) throw new InvalidOperationException(err);
        return state;
    }

    /// <summary>Saves and closes the game.</summary>
    public void Dispose()
    {
        if (!_open) return;
        _open = false;
        OntoLibrary.Close();
    }
}
