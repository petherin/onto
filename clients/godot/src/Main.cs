using System;
using Godot;
using Onto.Game;
using Onto.Native;
using Onto.Ui;
using Onto.World;

namespace Onto;

/// <summary>
/// The desktop client: opens the traveller's game (saved in Godot's user
/// folder), builds the place they stand in, and plays a move when they
/// walk into a gate or a rift, or type one at the console.
/// </summary>
public partial class Main : Node3D
{
    OntoGame? _game;
    GameState? _state;
    Player _player = null!;
    Hud _hud = null!;
    WorldEnvironment _sky = null!;
    Node3D? _place;
    bool _moving;
    // --shot=<file> on the command line (after --): the view is saved there
    // once it has settled, and the client quits; --play=<line> plays a line
    // first. For seeing the client without sitting at it.
    string? _shot;
    int _frames;

    public override void _Ready()
    {
        OntoLibrary.Directory = ProjectSettings.GlobalizePath("res://bin");
        _sky = new WorldEnvironment();
        AddChild(_sky);
        AddChild(new DirectionalLight3D
        {
            RotationDegrees = new Vector3(-48, -35, 0),
            LightEnergy = 1.3f,
            ShadowEnabled = true,
            DirectionalShadowMaxDistance = 120,
        });
        _player = new Player();
        AddChild(_player);
        _hud = new Hud();
        _hud.Command += Play;
        AddChild(_hud);

        try
        {
            _game = OntoGame.Open(ProjectSettings.GlobalizePath("user://"));
            Show(_game.State(), arrived: true);
            foreach (var arg in OS.GetCmdlineUserArgs())
            {
                if (arg.StartsWith("--play=")) Play(arg["--play=".Length..]);
                if (arg.StartsWith("--shot=")) _shot = arg["--shot=".Length..];
            }
        }
        catch (Exception e)
        {
            _hud.Say($"The game wouldn't open: {e.Message}");
            GD.PushError(e.ToString());
        }
    }

    public override void _Process(double delta)
    {
        _player.Held = _hud.Typing;
        if (_shot != null && ++_frames == 90)
        {
            Screenshot(_shot);
            GetTree().Quit();
        }
    }

    public override void _UnhandledInput(InputEvent e)
    {
        if (e is InputEventKey { Pressed: true, Keycode: Key.F12 })
        {
            var file = ProjectSettings.GlobalizePath($"user://screenshots/onto-{Time.GetDatetimeStringFromSystem().Replace(':', '-')}.png");
            Screenshot(file);
            _hud.Notice($"Saved {file}");
        }
    }

    // Screenshot saves the view as a PNG at file.
    void Screenshot(string file)
    {
        System.IO.Directory.CreateDirectory(System.IO.Path.GetDirectoryName(file)!);
        var err = GetViewport().GetTexture().GetImage().SavePng(file);
        GD.Print(err == Error.Ok ? $"Saved {file}" : $"Couldn't save {file}: {err}");
    }

    public override void _Notification(int what)
    {
        if (what == NotificationWMCloseRequest || what == NotificationPredelete) _game?.Dispose();
    }

    // Play plays a line, and if it moved the traveller, builds where they
    // arrived.
    void Play(string line)
    {
        if (_game is null || _state is null) return;
        try
        {
            var before = _state.Session;
            var after = _game.Run(line);
            var moved = after.Session.Location != before.Location;
            Show(after, moved);
            if (!moved && line.Trim() != "") _hud.Notice(after.Response);
        }
        catch (Exception e)
        {
            _hud.Say(e.Message);
        }
    }

    void Show(GameState state, bool arrived)
    {
        _state = state;
        _hud.Show(state);
        if (!arrived) return;
        _place?.QueueFree();
        _place = PlaceBuilder.Build(state.Session, Enter);
        AddChild(_place);
        _sky.Environment = Realities.Environment(state.Session);
        _player.Place(PlaceBuilder.Arrival, PlaceBuilder.ArrivalYaw);
        _hud.Notice(state.Session.ShortOntoAddress.Replace("onto://", ""), 3);
        GD.Print($"At {state.Session.ShortOntoAddress}: {state.Session.Ways.Count} ways on");
    }

    // Enter is walking into a portal: its move is played once physics is
    // done with this frame (the place may be rebuilt).
    void Enter(Portal portal)
    {
        if (_moving) return;
        var way = portal.Way;
        if (way.Barred != "")
        {
            _hud.Notice(way.Barred, 6);
            _player.StepBack(1.6f);
            return;
        }
        if (way.Ask)
        {
            _player.StepBack(1.6f);
            _hud.Prompt(way.Command + " ");
            _hud.Notice("Which creature? (dog, bee, bat, cat, eagle…) then Enter", 6);
            return;
        }
        _moving = true;
        Callable.From(() =>
        {
            var at = _state?.Session.Location;
            Play(way.Command);
            if (_state?.Session.Location == at) _player.StepBack(1.6f);
            _moving = false;
        }).CallDeferred();
    }
}
