// @ts-check
// What can be found in another century's picture of the street. These are part
// of the picture itself, so there is no cut-out: only where each is on the
// 900×1200 picture, as [x, y, width, height], and what to say of it. Positions
// come from the out/*.finds.json files (see tools/street-art/README.md).

/** @type {Record<string, Record<string, {hit: number[], text: string}>>} */
export const ERAS = {
  gaslight: {
    "handcart": { hit: [431, 904, 401, 268], text: "The bakery's flour comes by handcart." },
    "ladder": { hit: [695, 735, 55, 175], text: "The lamplighter has left his ladder against the lamp." },
    "coal-smoke": { hit: [125, 35, 200, 165], text: "Coal smoke leans from the chimneys." },
    "bare-wall": { hit: [172, 436, 58, 80], text: "There is no dish on the wall. There is nothing yet to receive." },
    "cobbles": { hit: [0, 1084, 403, 116], text: "The road is stone setts, polished by wheels." },
  },
};

/** Pictures with something nearer than the pavement (f_<picture>.webp, the size
 * of the picture), drawn again over the cut-outs so that they stand behind it,
 * and the cut-outs that stay on top: the dog, else hidden, sits in the cart.
 * @type {Record<string, string[]>} */
export const FRONTS = { gaslight: ["strange-dog"] };

/** Every find of every period, by name. */
export const ERA_FINDS = Object.assign({}, ...Object.values(ERAS));
