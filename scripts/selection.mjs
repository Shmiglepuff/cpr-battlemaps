import { CELL, selectionBounds } from "./plan.mjs";

// Keep structural elements, apartment backdrops and markers out of bulk edits.
export const isFurnishing = (o) =>
  o?.type === "prop" &&
  !o.unit &&
  !o.baked &&
  !["entry", "stairs", "smoke"].includes(o.key);

const epsilon = 1e-6;
export function enclosed(items, area) {
  return items.filter((o) => {
    if (!isFurnishing(o)) return false;
    const r = selectionBounds(o);
    return (
      r.x >= area.x - epsilon &&
      r.y >= area.y - epsilon &&
      r.x + r.w <= area.x + area.w + epsilon &&
      r.y + r.h <= area.y + area.h + epsilon
    );
  });
}

export function envelope(objects) {
  const boxes = objects.map(selectionBounds);
  const x = Math.min(...boxes.map((r) => r.x));
  const y = Math.min(...boxes.map((r) => r.y));
  return {
    x,
    y,
    w: Math.max(...boxes.map((r) => r.x + r.w)) - x,
    h: Math.max(...boxes.map((r) => r.y + r.h)) - y,
  };
}

// Apply one translation to the whole selection. Clamping each item separately
// would squash a row of furniture against the edge of the map.
export function offset(box, width, height, dx, dy) {
  const limit = (d, lo, hi) =>
    Math.min(
      Math.max(0, Math.floor(hi + epsilon)),
      Math.max(Math.min(0, Math.ceil(lo - epsilon)), d),
    );
  return {
    x: limit(dx, -box.x, width - box.x - box.w),
    y: limit(dy, -box.y, height - box.y - box.h),
  };
}

export function moveFrom(objects, starts, delta) {
  objects.forEach((o, i) => {
    o.x = starts[i].x + delta.x;
    o.y = starts[i].y + delta.y;
  });
}

export function copies(objects, width, height, inPlace = false) {
  const result = structuredClone(objects);
  if (!inPlace) {
    const box = envelope(result);
    const d = CELL / 2;
    const forward = offset(box, width, height, d, d);
    const back = offset(box, width, height, -d, -d);
    moveFrom(result, result, {
      x: forward.x >= -back.x ? forward.x : back.x,
      y: forward.y >= -back.y ? forward.y : back.y,
    });
  }
  return result;
}

export function turn(objects, width, height) {
  const box = envelope(objects);
  const cx = box.x + box.w / 2,
    cy = box.y + box.h / 2;
  const rotated = objects.map((o) => ({
    ...o,
    x: cx - (o.y + o.h / 2 - cy) - o.w / 2,
    y: cy + (o.x + o.w / 2 - cx) - o.h / 2,
    rotation: ((o.rotation || 0) + 90) % 360,
  }));
  const r = envelope(rotated);
  if (r.w > width + epsilon || r.h > height + epsilon) return false;
  const dx = Math.max(-r.x, Math.min(0, width - r.x - r.w));
  const dy = Math.max(-r.y, Math.min(0, height - r.y - r.h));
  // Mixed odd/even tile sizes need subpixel centres. Round only on export.
  objects.forEach((o, i) => {
    const next = rotated[i];
    o.x = +(next.x + dx).toFixed(8);
    o.y = +(next.y + dy).toFixed(8);
    o.rotation = next.rotation;
  });
  return true;
}

// Align the visible silhouette, including padding and rotation. Distribution
// keeps the outer edges fixed and leaves equal gaps between neighbouring items.
export function arrange(objects, axis, mode) {
  const size = axis === "x" ? "w" : "h";
  const all = envelope(objects);
  const rows = objects.map((obj) => ({ obj, box: selectionBounds(obj) }));
  const spread = mode === "spread";
  let gap = 0,
    cursor = all[axis];
  if (spread) {
    if (objects.length < 3) return false;
    gap =
      (all[size] - rows.reduce((sum, r) => sum + r.box[size], 0)) /
      (objects.length - 1);
    if (gap < -epsilon) return false;
    rows.sort((a, b) => a.box[axis] - b.box[axis]);
  }
  for (const { obj, box } of rows) {
    const factor = mode === "end" ? 1 : mode === "center" ? 0.5 : 0;
    const target = spread
      ? cursor
      : all[axis] + factor * (all[size] - box[size]);
    obj[axis] += Math.round(target - box[axis]);
    cursor += box[size] + gap;
  }
  return true;
}
