// @ts-check
// Onto Reality Map — the selection state several modules share.
//
// ES module bindings can only be reassigned by the module that declares them,
// so the few pieces of view state that many modules both read and change live
// on this one mutable object instead. Everything else stays in the module that
// owns it (exported read-only where others need to see it).

export const S = {
  // selectedId is the node picked by a click or a search: the camera focuses it,
  // the inspector describes it, and Enter / double-click travels there.
  selectedId: null,
  // hoveredId is the node under the pointer, if any. draw() reveals its full
  // (un-abbreviated) label; cleared while dragging and when the pointer leaves
  // the canvas.
  hoveredId: null,
  // hoveredGhost / selectedGhost hold a ghost move's mode (see ghosts.js); a
  // ghost selection and a node selection never coexist.
  hoveredGhost: null,
  selectedGhost: null,
};
