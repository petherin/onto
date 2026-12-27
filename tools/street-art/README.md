# Street view art

`scene.py` models the street in Blender and `render.sh` renders the pictures
the web app's street view shows. Each change is a
cut-out (`overlays.py`), except the two the page draws itself, placed by
`static/street/drawn.js`.

`gaslight` is the same street in the 1800s: `scene.py` leaves out what is
modern and `gaslight.py` adds the rest. What can be found in it is part of the
picture, listed in `static/street/eras.js`; `out/gaslight.png.finds.json` says
where each thing landed (the smoke, wall and road are set by eye). Camera and
light match the home picture, so that the cut-outs fit both.

The view holds the screen, water and flower positions, copied from the
`out/*.png.json` files. If you move the camera or those objects, update
`internal/interface/web/static/street/layout.js` to match.
