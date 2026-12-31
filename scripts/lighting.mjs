import { CELL, sides, selectionBounds } from "./plan.mjs";
import { trace } from "./rays.mjs";
import { box, surface, random } from "./materials.mjs";

export const powerModes = {
  normal: "Рабочий свет",
  emergency: "Аварийный",
  off: "Обесточено",
};
export const fixtures = {
  point: ["Лампа", 360],
  display: ["Экран", 115],
  gate: ["Щель под воротами", 52],
  sign: ["Вывеска", 178],
};
export const heights = ["Плоский · без тени", "Низкий", "Средний", "Высокий"];
const flat = new Set(
  "entry smoke stairs fl101 fl102 fl103 carpet st068 st070 st136 st139 st141 st203 si078 fo006 fo007 fo008 fo009 si028 si029".split(
    " ",
  ),
);
const tall = new Set(
  "rack van vending palm tree speaker in044 fl025 fl074 fl108 fl114 st197 si076 fl005".split(
    " ",
  ),
);
const low = new Set(
  "fl018 fl020 fl021 fl067 fl069 fl059 fl060 fl058 fl080 fl081 fl082 fl083 fl084 fl093 fl110 si030 si034 in007 in012 in018 st181 st182 st208".split(
    " ",
  ),
);
export function profile(o) {
  if (o.shadowHeight != null) return o.shadowHeight;
  const key = o.src?.split("/").pop()?.split(".")[0] || o.key;
  if (flat.has(key) || o.baked || o.unit) return 0;
  if (tall.has(key)) return 3;
  if (low.has(key) || Math.max(o.w, o.h) <= 36) return 1;
  return 2;
}
// Position and z-order describe support. No fragile object IDs or cross-world
// links are needed, and moving an item off the tabletop releases it.
export function restsOn(o, base) {
  if (
    o === base ||
    profile(base) < 2 ||
    base.type !== "prop" ||
    base.baked ||
    base.unit
  )
    return false;
  const a = selectionBounds(o),
    b = selectionBounds(base);
  if (a.w * a.h >= b.w * b.h * 0.78) return false;
  const ang = (-(base.rotation || 0) * Math.PI) / 180,
    dx = a.x + a.w / 2 - base.x - base.w / 2,
    dy = a.y + a.h / 2 - base.y - base.h / 2;
  const u = 0.5 + (dx * Math.cos(ang) - dy * Math.sin(ang)) / base.w;
  const v = 0.5 + (dx * Math.sin(ang) + dy * Math.cos(ang)) / base.h;
  const [left, top, right, bottom] = base.hit || [0, 0, 1, 1];
  return u >= left && u <= right && v >= top && v <= bottom;
}
export function lampConfig(o, power) {
  const { walls = true, ...config } = o.light || {
    alpha: 0.21,
    bright: 0,
    dim: o.radius,
    animation: { type: "pulse", speed: 2, intensity: 1 },
  };
  config.color = o.color;
  if (power === "emergency") {
    config.color = "#ff4925";
    config.dim = o.radius * 0.7;
    config.bright = 0;
    config.alpha = Math.min(0.55, (config.alpha ?? 0.21) * 1.5);
  }
  return { config, walls, hidden: power === "off" };
}
export function blockers(segments, items) {
  const edges = segments
    .filter((o) => !o.door?.open && o.wall?.light !== 0)
    .map((o) => ({ c: o.c, half: o.wall?.light === 10 }));
  for (const o of items) {
    if (
      (o.type === "block" && o.obscures) ||
      (o.hp && ["rack", "van", "vending"].includes(o.key))
    ) {
      const d = o.rotation % 180 ? (o.w - o.h) / 2 : 0;
      for (const c of sides({
        x: o.x + d,
        y: o.y - d,
        w: o.w - 2 * d,
        h: o.h + 2 * d,
      }))
        edges.push({ c });
    }
  }
  return edges;
}
const paths = new WeakMap();
function lightShape(o, radius, angle, edges) {
  const { x, y } = o;
  const near = edges.filter(
    ({ c: [a, b, u, v] }) =>
      Math.min(a, u) <= x + radius &&
      Math.max(a, u) >= x - radius &&
      Math.min(b, v) <= y + radius &&
      Math.max(b, v) >= y - radius,
  );
  const key = JSON.stringify([x, y, o.rotation, radius, angle, near]);
  const cached = paths.get(o);
  if (cached?.key === key) return cached.shape;
  const shape = trace(o, radius, angle, near);
  paths.set(o, { key, shape });
  return shape;
}
export function sceneLamp(o, config, edges, walls = true) {
  const radius = (Math.max(config.dim || 0, config.bright || 0) * CELL) / 2;
  if (!(radius > 0) || config.alpha === 0) return null;
  return {
    x: o.x,
    y: o.y,
    fixture: o.fixture,
    angle: config.angle ?? 360,
    rotation: o.rotation || 0,
    radius,
    alpha: config.alpha ?? 0.21,
    color: config.color,
    shape: lightShape(o, radius, config.angle ?? 360, walls ? edges : []),
  };
}
export function lampsFor(items, segments, power) {
  if (power === "off") return [];
  const edges = blockers(segments, items);
  return items
    .filter((o) => o.type === "light")
    .map((o) => {
      const { config, walls } = lampConfig(o, power);
      return sceneLamp(o, config, edges, walls);
    })
    .filter(Boolean);
}
let hit;
export function direction(o, lamps) {
  const x = o.x + o.w / 2,
    y = o.y + o.h / 2;
  let best = 0.001,
    dir = null;
  for (const l of lamps) {
    const dx = x - l.x,
      dy = y - l.y,
      d = Math.hypot(dx, dy);
    if (d < 1 || d >= l.radius) continue;
    const strength = (1 - d / l.radius) * (l.alpha ?? 0.21);
    hit ??= surface(1, 1);
    if (strength <= best) continue;
    // For solid covers the centre is inside the object's own light blocker.
    // Test the edge facing the lamp as well, just outside the footprint.
    let lit = hit.isPointInPath(l.shape, x, y);
    if (!lit && ["van", "vending", "rack"].includes(o.key)) {
      const halfW = (o.rotation % 180 ? o.h : o.w) / 2,
        halfH = (o.rotation % 180 ? o.w : o.h) / 2;
      const near = Math.min(halfW / Math.abs(dx), halfH / Math.abs(dy)) + 1 / d;
      lit =
        near < 1 && hit.isPointInPath(l.shape, x - near * dx, y - near * dy);
    }
    if (lit) {
      best = strength;
      dir = { x: dx / d, y: dy / d, strength };
    }
  }
  return dir;
}
const shadows = new WeakMap();
function silhouette(im, w, h) {
  const scale = Math.min(1.5, 320 / Math.max(w, h)),
    pad = 12;
  const width = Math.max(1, Math.round(w * scale)),
    height = Math.max(1, Math.round(h * scale));
  const id = [width, height, Math.round(scale * 10)].join(",");
  const cache = shadows.get(im) || new Map();
  if (cache.has(id)) return cache.get(id);
  const g = surface(width + 2 * pad, height + 2 * pad);
  g.filter = "blur(" + Math.max(0.7, 1.9 * scale) + "px)";
  g.drawImage(im, pad, pad, width, height);
  g.filter = "none";
  g.globalCompositeOperation = "source-in";
  box(g, "#010311", 0, 0, g.canvas.width, g.canvas.height);
  const mask = { image: g.canvas, x: (pad * w) / width, y: (pad * h) / height };
  if (cache.size >= 4) cache.delete(cache.keys().next().value);
  cache.set(id, mask);
  shadows.set(im, cache);
  return mask;
}
export function shade(g, o, im, lamps) {
  const h = profile(o);
  if (!im || !h || o.w <= 0 || o.h <= 0) return;
  const m = silhouette(im, o.w, o.h),
    dx = o.w / 2 + m.x,
    dy = o.h / 2 + m.y;
  const dir = direction(o, lamps);
  function pass(x, y, alpha, size) {
    g.save();
    g.translate(o.x + o.w / 2 + x, o.y + o.h / 2 + y);
    g.rotate(((o.rotation || 0) * Math.PI) / 180);
    g.scale(size * Math.sign(o.scaleX || 1), size * Math.sign(o.scaleY || 1));
    g.globalAlpha *= alpha * (o.alpha ?? 1);
    g.drawImage(m.image, -dx, -dy, 2 * dx, 2 * dy);
    g.restore();
  }
  if (dir) {
    const offset = [0, 2.5, 6, 10][h],
      density = Math.min(0.58, dir.strength * 2.7);
    pass(dir.x * offset, dir.y * offset, density, 1);
    pass(dir.x * offset * 0.55, dir.y * offset * 0.55, density * 0.7, 1);
  }
  pass(0, h * 0.72, 0.76, 1 + Math.min(0.07, (1 + h) / Math.max(o.w, o.h)));
}
function tint(color) {
  return typeof color === "string"
    ? color
    : color == null
      ? "#e8ecff"
      : "#" + Number(color).toString(16).padStart(6, "0").slice(-6);
}
function pool(g, x, y, w, h, color, alpha) {
  g.save();
  g.translate(x, y);
  g.scale(w, h);
  const s = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  s.addColorStop(0, color);
  s.addColorStop(1, "transparent");
  g.globalAlpha *= alpha;
  box(g, s, -1, -1, 2, 2);
  g.restore();
}
// Draw only the finish of the topmost floor at each pixel. Subtract the
// previous finish on overlap, so a rug laid over wet asphalt stays matte.
export function reflections(g, lamps, base, floors, width, height) {
  if (!lamps.length) return;
  const layers = [{ base, x: 0, y: 0, w: width, h: height }, ...floors];
  for (const l of lamps) {
    const { x, y, radius, shape } = l,
      reach = Math.min(radius * 0.72, 192);
    const nearby = layers.filter(
      (o) =>
        o.x < x + reach &&
        o.y < y + reach &&
        o.x + o.w > x - reach &&
        o.y + o.h > y - reach,
    );

    g.save();
    g.clip(shape);
    for (const o of nearby.reverse()) {
      g.save();
      const area = new Path2D();
      area.rect(o.x, o.y, o.w, o.h);
      g.clip(area);
      g.globalCompositeOperation = "screen";
      g.globalAlpha = Math.min(1, (l.alpha ?? 0.21) * 3);
      const color = tint(l.color);
      g.translate(x, y);
      g.rotate(((l.rotation || 0) * Math.PI) / 180);
      if (l.fixture === "display") {
        pool(g, 0, 18, 38, 12, color, 0.74);
        for (const y of [15, 19, 23]) pool(g, 0, y, 29, 1.8, color, 0.81);
      } else if (l.fixture === "gate") {
        pool(g, 0, reach * 0.37, reach * 0.19, reach * 0.72, color, 0.64);
        pool(g, 0, 6, reach * 0.3, 8, color, 0.94);
      }
      if (o.base === "asphalt") {
        const r = random(431);
        pool(g, 0, reach * 0.25, reach * 0.28, reach * 0.68, color, 0.48);
        for (let i = 0; i < 100; i++) {
          const d = r(),
            w = (1 - d) * reach * (0.03 + r() * 0.24);
          g.save();
          g.globalAlpha *= (1 - d) * (0.15 + r() * 0.66);
          box(
            g,
            color,
            (r() - 0.5) * reach * 0.21 - w * 0.5,
            d * reach,
            w,
            0.5 + r() * 1.45,
          );
          g.restore();
        }
      } else if (o.base === "steel") {
        pool(g, 0, reach * 0.16, reach * 0.44, reach * 0.53, color, 0.51);
        pool(g, 0, reach * 0.12, reach * 0.61, 6, color, 0.86);
        for (let j = -2; j < 4; j++)
          pool(g, 0, reach * 0.12 + j * 4, reach * 0.37, 1, color, 0.46);
      } else if (o.base === "wood") {
        pool(g, 0, reach * 0.13, reach * 0.48, reach * 0.27, color, 0.27);
        for (let j = 0; j < 4; j++)
          pool(g, j * 3, reach * 0.15 + j * 6, reach * 0.2, 1.5, color, 0.23);
      } else if (o.base !== "red" && o.base !== "carbon")
        pool(g, 0, reach * 0.15, reach * 0.65, reach * 0.5, color, 0.17);
      g.restore();
      // Pass the remaining visible area down to the next floor.
      if (
        o.x <= x - reach &&
        o.y <= y - reach &&
        o.x + o.w >= x + reach &&
        o.y + o.h >= y + reach
      )
        break;
      area.rect(0, 0, width, height);
      g.clip(area, "evenodd");
    }
    g.restore();
  }
}
// Feather the outer edges of a beam without blurring the actual wall mask.
// Reuse a small local light cookie regardless of the scene dimensions.
const beams = new Map();
function cone(g, l, c) {
  const angle = l.angle,
    r = l.radius;
  if (!(angle > 0 && angle < 360)) return pool(g, l.x, l.y, r, r, c, 1);
  const id = angle + c;
  let image = beams.get(id);
  if (!image) {
    const b = surface(320, 320);
    pool(b, 160, 160, 160, 160, c, 1);
    const v = angle / 360,
      fade = Math.min(0.05, v * 0.24);
    const mask = b.createConicGradient(
      ((90 - angle / 2) * Math.PI) / 180,
      160,
      160,
    );
    mask.addColorStop(0, "transparent");
    mask.addColorStop(fade, "black");
    mask.addColorStop(v - fade, "black");
    mask.addColorStop(v, "transparent");
    mask.addColorStop(1, "transparent");
    b.globalCompositeOperation = "destination-in";
    box(b, mask, 0, 0, 320, 320);
    image = b.canvas;
    if (beams.size >= 24) beams.delete(beams.keys().next().value);
    beams.set(id, image);
  }
  g.save();
  g.translate(l.x, l.y);
  g.rotate(((l.rotation || 0) * Math.PI) / 180);
  g.drawImage(image, -r, -r, r * 2, r * 2);
  g.restore();
}
export function illuminate(g, lamps, coresOnly = false) {
  for (const l of lamps) {
    if (!(l.radius > 0)) continue;
    const { x, y, radius: r, shape } = l,
      c = tint(l.color);
    g.save();
    g.clip(shape);
    g.globalCompositeOperation = "screen";
    g.globalAlpha = Math.min(1, (l.alpha ?? 0.21) * 2.1);
    if (!coresOnly) cone(g, l, c);
    if (l.fixture && l.fixture !== "point") {
      g.translate(x, y);
      g.rotate(((l.rotation || 0) * Math.PI) / 180);
      const width = l.fixture === "display" ? 17 : 38;
      pool(g, 0, 12, width * 1.35, 20, c, 0.8);
      pool(g, 0, 10, width, 3, c, 1);
      if (l.fixture === "sign")
        for (let j = 0; j < 3; j++)
          pool(g, (j - 1) * 11, 15, 2, 10, "#fff9ec", 0.72);
      g.restore();
      continue;
    }
    pool(g, x, y, Math.min(54, r), Math.min(54, r), c, 0.62);
    pool(g, x, y, Math.min(16, r), Math.min(16, r), c, 0.62);
    g.restore();
  }
}
export function darkness(g, power, w, h) {
  if (power === "off") box(g, "#040e21a8", 0, 0, w, h);
  if (power === "emergency") box(g, "#090d1d75", 0, 0, w, h);
}
