# Street corner prototype

A test of a different way to show reality moves: one place that stays put
while you cross into other quantum branches, simulations and ways of seeing.
It isn't connected to the game.

    python3 -m http.server 8000 --directory prototypes/street-corner

Then open <http://localhost:8000>. Opening `index.html` as a file won't work,
because the page reads the pictures' pixels.

## Re-rendering

`scene.py` models the street and `render.sh` renders every view.

The page holds screen, sign, water and flower positions copied from the
`out/*.png.json` files. If you move the camera or those objects, update
`SCREENS`, `SIGN`, `WATER` and `FLOWERS` in `index.html` by hand.

## Known limits

- Each reality is a whole picture, so combinations don't scale. Changes
  would need to be separate patches that stack.
- Dragging only shifts the picture slightly; there is no real parallax.
- Sound hasn't been checked by ear.
