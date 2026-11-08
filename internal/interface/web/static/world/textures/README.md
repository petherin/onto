# Surface textures

Real surfaces for the walk view's three.js renderer (`../gl-three.js`), baked
by `scripts/textures.py` (`make textures`) from [Poly Haven](https://polyhaven.com)
scans. All are **CC0** (public domain): free to use, no attribution required,
credited here anyway.

| file          | Poly Haven asset                                                        |
|---------------|-------------------------------------------------------------------------|
| `brick.*`     | [red_brick_03](https://polyhaven.com/a/red_brick_03)                     |
| `stone.*`     | [castle_wall_slates](https://polyhaven.com/a/castle_wall_slates)         |
| `roof.*`      | [roof_slates_02](https://polyhaven.com/a/roof_slates_02)                 |
| `grass.*`     | [sparse_grass](https://polyhaven.com/a/sparse_grass)                     |
| `paving.*`    | [large_grey_tiles](https://polyhaven.com/a/large_grey_tiles)             |
| `wood.*`      | [weathered_planks](https://polyhaven.com/a/weathered_planks)             |

Each is two 512 px JPEGs: `.detail.jpg`, the colour as detail round its mean
(the reality's palette still sets the hue), and `.surface.jpg`, the normal
map's x and y with roughness in blue. See the script for the exact encoding.
