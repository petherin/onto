using Godot;

namespace Onto.World;

/// <summary>
/// The traveller, walked in the first person: W A S D or the arrows to
/// move, shift to hurry, the mouse to look (click to take the mouse, Esc to
/// let it go).
/// </summary>
public partial class Player : CharacterBody3D
{
    const float WalkSpeed = 4.5f, RunSpeed = 9f, Gravity = 18f, Sensitivity = 0.0025f;

    /// <summary>The player can't move (typing at the console).</summary>
    public bool Held { get; set; }

    Camera3D _eye = null!;
    float _pitch;

    public override void _Ready()
    {
        AddChild(new CollisionShape3D { Shape = new CapsuleShape3D { Radius = 0.35f, Height = 1.8f }, Position = new Vector3(0, 0.9f, 0) });
        _eye = new Camera3D { Position = new Vector3(0, 1.65f, 0), Fov = 72, Current = true };
        AddChild(_eye);
    }

    /// <summary>Stand at position, facing yaw (radians; 0 looks north).</summary>
    public void Place(Vector3 position, float yaw)
    {
        Position = position;
        Rotation = new Vector3(0, yaw, 0);
        Velocity = Vector3.Zero;
        _pitch = -0.05f;
        _eye.Rotation = new Vector3(_pitch, 0, 0);
    }

    /// <summary>Step back from what you walked into.</summary>
    public void StepBack(float distance)
    {
        Position += Transform.Basis.Z * distance;
        Velocity = Vector3.Zero;
    }

    public override void _UnhandledInput(InputEvent e)
    {
        if (e is InputEventMouseButton { Pressed: true } && Input.MouseMode != Input.MouseModeEnum.Captured && !Held)
        {
            Input.MouseMode = Input.MouseModeEnum.Captured;
            GetViewport().SetInputAsHandled();
        }
        else if (e is InputEventMouseMotion m && Input.MouseMode == Input.MouseModeEnum.Captured)
        {
            RotateY(-m.Relative.X * Sensitivity);
            _pitch = Mathf.Clamp(_pitch - m.Relative.Y * Sensitivity, -1.4f, 1.4f);
            _eye.Rotation = new Vector3(_pitch, 0, 0);
        }
        else if (e is InputEventKey { Pressed: true, Keycode: Key.Escape })
        {
            Input.MouseMode = Input.MouseModeEnum.Visible;
        }
    }

    public override void _PhysicsProcess(double delta)
    {
        var dt = (float)delta;
        var v = Velocity;
        v.Y = IsOnFloor() ? 0 : v.Y - Gravity * dt;

        var dir = Vector2.Zero;
        if (!Held)
        {
            if (Input.IsKeyPressed(Key.W) || Input.IsKeyPressed(Key.Up)) dir.Y -= 1;
            if (Input.IsKeyPressed(Key.S) || Input.IsKeyPressed(Key.Down)) dir.Y += 1;
            if (Input.IsKeyPressed(Key.A) || Input.IsKeyPressed(Key.Left)) dir.X -= 1;
            if (Input.IsKeyPressed(Key.D) || Input.IsKeyPressed(Key.Right)) dir.X += 1;
        }
        var speed = Input.IsKeyPressed(Key.Shift) ? RunSpeed : WalkSpeed;
        var move = (Transform.Basis * new Vector3(dir.X, 0, dir.Y)).Normalized() * speed;
        // Ease into and out of a walk rather than starting and stopping dead.
        var ease = Mathf.Min(1, (dir == Vector2.Zero ? 10 : 8) * dt);
        v.X = Mathf.Lerp(v.X, move.X, ease);
        v.Z = Mathf.Lerp(v.Z, move.Z, ease);
        Velocity = v;
        MoveAndSlide();
    }
}
