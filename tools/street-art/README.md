# Street view art

`scene.py` models the street in Blender and `render.sh` renders the pictures
the web app's street view shows.

The view holds the screen, sign, water and flower positions, copied from the
`out/*.png.json` files. If you move the camera or those objects, update
`internal/interface/web/static/street/layout.js` to match.
