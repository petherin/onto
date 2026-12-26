# Street view art

`scene.py` models the street in Blender and `render.sh` renders the pictures
the web app's street view shows. Each change is a
cut-out (`overlays.py`), except the two the page draws itself, placed by
`static/street/drawn.js`.

The view holds the screen, water and flower positions, copied from the
`out/*.png.json` files. If you move the camera or those objects, update
`internal/interface/web/static/street/layout.js` to match.
