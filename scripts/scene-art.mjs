// Resolve the *live* tiles, not positions in the saved editor plan. This also
// works on older VOLT scenes. Never use hidden assets to build a player layer.
import { BASE, ID, floors } from "./plan.mjs";
import { material } from "./materials.mjs";
import { architecture } from "./architecture.mjs";
import { reflections, illuminate } from "./lighting.mjs";

function key(src) {
  if (!src?.startsWith(BASE) || !src.endsWith(".svg")) return "";
  return src.slice(BASE.length, -4);
}
export function floorKey(src) {
  const id = key(src);
  return Object.hasOwn(floors, id) ? id : null;
}
export function tileModel(t) {
  const src = t.texture.src,
    w = t.width * Math.abs(t.texture.scaleX ?? 1),
    h = t.height * Math.abs(t.texture.scaleY ?? 1);
  return {
    src,
    key: key(src) || "custom",
    x: t.x - w / 2,
    y: t.y - h / 2,
    w,
    h,
    rotation: t.rotation,
    alpha: t.alpha,
    scaleX: t.texture.scaleX,
    scaleY: t.texture.scaleY,
    shadowHeight: t.flags?.[ID]?.shadowHeight,
  };
}
export function liveLayout(tiles, walls) {
  const floors = [],
    parts = [],
    furniture = new Set(),
    details = new Set();
  const doors = walls.filter((d) => d.door);
  for (const t of tiles) {
    if (
      t.hidden ||
      !t.texture?.src ||
      !t.flags?.[ID] ||
      t.texture.anchorX !== 0.5 ||
      t.texture.anchorY !== 0.5
    )
      continue;
    const o = tileModel(t),
      base = floorKey(o.src);
    if (base && !t.rotation && (t.alpha ?? 1) === 1) {
      floors.push({ ...o, base });
      details.add(t);
    } else if (
      ["glass", "wall", "door"].includes(o.key) &&
      (t.alpha ?? 1) === 1
    ) {
      const angle = (t.rotation * Math.PI) / 180;
      const open =
        o.key === "door" &&
        doors.some(
          ({ c: [x, y, u, v], ds }) =>
            ds === 1 && Math.hypot((x + u) / 2 - t.x, (y + v) / 2 - t.y) < 2,
        );
      parts.push({
        x: t.x - (o.w * Math.cos(angle)) / 2,
        y: t.y - (o.w * Math.sin(angle)) / 2,
        length: o.w,
        angle,
        kind: o.key,
        open,
      });
      details.add(t);
    } else if (t.sort >= 100 && !base) furniture.add(t);
  }
  return { floors, parts, furniture, details };
}
export function grounds(g, layout, base, w, h, lamps, cores = false) {
  for (const o of layout.floors) material(g, o.base, o.x, o.y, o.w, o.h);
  reflections(g, lamps, base, layout.floors, w, h);
  if (cores) illuminate(g, lamps, true);
}
export function structures(g, layout) {
  architecture(g, layout.parts);
}
