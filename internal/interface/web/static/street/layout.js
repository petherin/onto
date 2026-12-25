// @ts-check
// Where things are in the rendered pictures (900×1200), measured by
// tools/street-art/scene.py. Update these if the art is re-rendered from a
// different camera.
export const W = 900, H = 1200;
export const KEYS = ["home", "q1", "flood"];
// The set in the shop window, one per picture: the flooded one stands
// in front of the boards.
export const SCREENS = {
  home: {x: 373.9, y: 813.5, w: 80.4, h: 107.2},
  q1: {x: 373.9, y: 813.5, w: 80.4, h: 107.2},
  flood: {x: 417.2, y: 811.8, w: 84.7, h: 112.9},
};
// The shop sign, replaced in a simulation.
export const SIGN = {x:178.5,y:658.2,w:450.5,h:93.0};
// Where the flood meets the house fronts, left to right.
export const WATER = [[-56, 997], [1, 992], [55, 988], [106, 984], [154, 981], [200, 977], [243, 974], [284, 970], [323, 967], [361, 965], [396, 962], [430, 959], [463, 957], [494, 954], [524, 952], [552, 950], [580, 948], [606, 946], [631, 944], [656, 942], [679, 940], [701, 938], [723, 937], [744, 935], [764, 933], [784, 932], [803, 930], [821, 929], [839, 928], [856, 927], [872, 925], [888, 924], [904, 923], [919, 922], [933, 921], [948, 919], [961, 918], [975, 917], [988, 916]];
// The planter, which shows nectar guides to a bee.
export const FLOWERS = [[217, 953], [227, 952], [237, 952], [246, 951], [256, 950], [265, 950], [275, 949], [284, 949], [293, 948]];
