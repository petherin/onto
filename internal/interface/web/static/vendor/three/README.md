# three.js (vendored)

[three.js](https://threejs.org) r186 (npm `three@0.186.1`), MIT licence (LICENSE), for the walk view's
richer renderer (`world/gl-three.js`). Copied unchanged from the npm package, except that the add-ons'
`from 'three'` imports point at `../../three.module.js`: the page's Content-Security-Policy allows no
inline scripts, so there is no import map to resolve the bare name.

- `three.module.js`, `three.core.js`: from `build/`
- `addons/`: from `examples/jsm/` (post-processing passes and the shaders and maths they use)
