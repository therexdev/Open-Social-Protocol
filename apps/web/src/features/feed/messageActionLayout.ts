export interface ActionOffset { x: number; y: number }
export interface ActionViewport { left: number; top: number; width: number; height: number }
const STEP = 48, ROW = 68, EDGE = 12, CLEARANCE = 48;

/** Stable hit areas, with reactions above the message commands. */
export function messageActionLayout(groups: Array<"reaction" | undefined>, width: number) {
  const columns = Math.max(1, Math.floor((width - EDGE * 2) / STEP));
  const rows: number[][] = [];
  for (const group of ["reaction", undefined]) {
    const indices = groups.flatMap((value, index) => value === group ? [index] : []);
    for (let i = 0; i < indices.length; i += columns) rows.push(indices.slice(i, i + columns));
  }
  const offsets: ActionOffset[] = [];
  rows.forEach((row, index) => row.forEach((action, column) => {
    offsets[action] = { x: (column - (row.length - 1) / 2) * STEP, y: (index - rows.length + 1) * ROW };
  }));
  return offsets;
}

export function placeMessageActions(x: number, y: number, viewport: ActionViewport, offsets: ActionOffset[]) {
  const minX = Math.min(0, ...offsets.map(point => point.x)) - 28;
  const maxX = Math.max(0, ...offsets.map(point => point.x)) + 28;
  const minY = Math.min(0, ...offsets.map(point => point.y)) - 36;
  const maxY = Math.max(0, ...offsets.map(point => point.y)) + 44;
  const top = viewport.top + EDGE - minY, bottom = viewport.top + viewport.height - EDGE - maxY;
  const above = y - CLEARANCE - maxY, below = y + CLEARANCE - minY;
  const desired = above >= top ? above : below <= bottom ? below : above;
  return {
    left: Math.max(viewport.left + EDGE - minX, Math.min(viewport.left + viewport.width - EDGE - maxX, x)),
    top: Math.max(top, Math.min(bottom, desired)),
  };
}
