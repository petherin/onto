using System;
using System.Linq;
using Godot;
using Onto.Game;

namespace Onto.Ui;

/// <summary>
/// What is drawn over the world: where you are and how you stand (top
/// left), what the game last said (bottom), and a console to type any
/// command at (Enter or / to start typing, Esc to stop).
/// </summary>
public partial class Hud : CanvasLayer
{
    /// <summary>A line was typed at the console.</summary>
    public event Action<string>? Command;

    /// <summary>The console has the keyboard.</summary>
    public bool Typing => _console.HasFocus();

    Label _where = null!, _said = null!, _notice = null!;
    LineEdit _console = null!;
    double _noticeUntil;
    // The console has just taken the keyboard while a key may still be held
    // (walking into a rift that asks which creature): that key's repeats
    // are not typing ("wwwwdog").
    bool _ignoreHeld;

    public override void _Ready()
    {
        var top = Panel(new Vector2(16, 16));
        _where = Text(18);
        top.AddChild(_where);
        AddChild(top);

        var bottom = new VBoxContainer();
        bottom.SetAnchorsPreset(Control.LayoutPreset.BottomWide);
        bottom.OffsetLeft = 16; bottom.OffsetRight = -16; bottom.OffsetTop = -190; bottom.OffsetBottom = -16;
        // A long message grows the panel up the screen, never the console off it.
        bottom.GrowVertical = Control.GrowDirection.Begin;
        var saidPanel = Panel(Vector2.Zero);
        _said = Text(16);
        _said.AutowrapMode = TextServer.AutowrapMode.WordSmart;
        _said.CustomMinimumSize = new Vector2(0, 110);
        _said.MaxLinesVisible = 6;
        saidPanel.AddChild(_said);
        bottom.AddChild(saidPanel);
        _console = new LineEdit { PlaceholderText = "type a command (help, look, journal…) — Enter to type, Esc to walk" };
        _console.AddThemeFontSizeOverride("font_size", 16);
        _console.GuiInput += e =>
        {
            if (!_ignoreHeld || e is not InputEventKey key) return;
            if (key.Echo || !key.Pressed) _console.AcceptEvent();
            else _ignoreHeld = false; // a fresh key: typing has begun
        };
        _console.TextSubmitted += line =>
        {
            _console.Clear();
            _console.ReleaseFocus();
            if (line.Trim() != "") Command?.Invoke(line.Trim());
        };
        bottom.AddChild(_console);
        AddChild(bottom);

        _notice = Text(22);
        _notice.SetAnchorsPreset(Control.LayoutPreset.CenterTop);
        _notice.HorizontalAlignment = HorizontalAlignment.Center;
        _notice.OffsetTop = 90; _notice.OffsetLeft = -400; _notice.OffsetRight = 400;
        _notice.AutowrapMode = TextServer.AutowrapMode.WordSmart;
        AddChild(_notice);

        var dot = Text(18);
        dot.Text = "·";
        dot.SetAnchorsPreset(Control.LayoutPreset.Center);
        AddChild(dot);
    }

    public override void _Process(double delta)
    {
        _notice.Visible = Time.GetTicksMsec() / 1000.0 < _noticeUntil;
    }

    public override void _UnhandledInput(InputEvent e)
    {
        if (e is not InputEventKey { Pressed: true } key) return;
        if (!Typing && (key.Keycode == Key.Enter || key.Keycode == Key.Slash))
        {
            Prompt("");
            GetViewport().SetInputAsHandled();
        }
        else if (Typing && key.Keycode == Key.Escape)
        {
            _console.ReleaseFocus();
            GetViewport().SetInputAsHandled();
        }
    }

    /// <summary>Starts typing at the console, with text already there.</summary>
    public void Prompt(string text)
    {
        Input.MouseMode = Input.MouseModeEnum.Visible;
        _ignoreHeld = true;
        _console.Text = text;
        _console.GrabFocus();
        _console.CaretColumn = text.Length;
    }

    /// <summary>Shows the state: where you are, and what the game said.</summary>
    public void Show(GameState state)
    {
        var s = state.Session;
        var lines = new System.Collections.Generic.List<string> { s.ShortOntoAddress.Replace("onto://", "") };
        if (s.HasEnergy) lines.Add($"energy {s.Energy:0} / {s.EnergyMax:0}");
        if (s.Observer is not ("" or "Human")) lines.Add($"seeing as a {s.Observer}");
        if (s.Carrying != "") lines.Add($"carrying {s.Carrying} — take it home");
        else if (s.HasTarget) lines.Add($"objective {s.ObjectivesDone + 1}/{s.ObjectiveCount}: {s.TargetShortAddress.Replace("onto://", "")}");
        if (s.Won) lines.Add("all objectives done — you win!");
        if (s.Rank != "") lines.Add(s.Rank);
        _where.Text = string.Join("\n", lines);
        Say(state.Response.Trim() != "" ? state.Response : state.Look);
    }

    /// <summary>Shows what the game said along the bottom.</summary>
    public void Say(string text) => _said.Text = text.Trim();

    /// <summary>Shows a short notice across the middle for a few seconds.</summary>
    public void Notice(string text, double seconds = 4)
    {
        _notice.Text = text.Split('\n').FirstOrDefault(l => l.Trim() != "") ?? text;
        _noticeUntil = Time.GetTicksMsec() / 1000.0 + seconds;
    }

    static PanelContainer Panel(Vector2 at)
    {
        var panel = new PanelContainer { Position = at };
        var box = new StyleBoxFlat { BgColor = new Color(0.04f, 0.05f, 0.09f, 0.72f) };
        box.SetCornerRadiusAll(8);
        box.SetContentMarginAll(10);
        panel.AddThemeStyleboxOverride("panel", box);
        return panel;
    }

    static Label Text(int size)
    {
        var label = new Label();
        label.AddThemeFontSizeOverride("font_size", size);
        label.AddThemeColorOverride("font_outline_color", Colors.Black);
        label.AddThemeConstantOverride("outline_size", 4);
        return label;
    }
}
