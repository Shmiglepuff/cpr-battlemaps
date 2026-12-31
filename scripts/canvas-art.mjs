// Client-only decoration inside Foundry's primary group, below tokens,
// lighting and fog. Originals remain interactive and no Tile, Wall or
// Level document is edited. Only destroy textures created by this module.
import { ID } from "./plan.mjs";
import { surface, material } from "./materials.mjs";
import { sceneLamp, profile, shade, direction } from "./lighting.mjs";
import {
  liveLayout,
  grounds,
  structures,
  floorKey,
  tileModel,
} from "./scene-art.mjs";
import { polygon } from "./rays.mjs";
const layers = new Map();
let frame = 0;
function dispose(id) {
  const layer = layers.get(id);
  if (!layer) return;
  const { mesh, texture } = layer;
  if (!mesh.destroyed) {
    mesh.parent?.removeChild(mesh);
    mesh.destroy();
  }
  if (texture.valid) texture.destroy(true);
  layers.delete(id);
}
function clear() {
  cancelAnimationFrame(frame);
  frame = 0;
  for (const id of layers.keys()) dispose(id);
}
function artwork() {
  frame = 0;
  if (!canvas.ready) return;
  const { scene, level, primary } = canvas;
  if (!scene?.getFlag(ID, "plan") || !level) return clear();
  const at = (t) => !t.hidden && (!t.levels?.size || t.levels.has(level.id));
  const { width: w, height: h } = scene;
  const elevation = level.elevation.bottom;
  const tiles = [...scene.tiles].filter(at).sort((a, b) => a.sort - b.sort);
  const walls = [...scene.walls].filter(at);
  const base = floorKey(level.background.src),
    layout = liveLayout(tiles, walls);
  const edges = walls
    .filter((d) => d.light !== 0 && !(d.door && d.ds === 1))
    .map((d) => ({ c: d.c, half: d.light === 10 }));
  const lamps = [];
  for (const a of scene.lights) {
    if (!at(a) || !a.flags?.[ID] || a.config.alpha === 0) continue;
    const source = a.object?.lightSource,
      fixture = a.flags[ID].fixture;
    if (source && !source.active) continue;
    if (source?.shape?.points?.length) {
      lamps.push({
        ...source.data,
        fixture,
        rotation: a.rotation,
        shape: polygon(source.shape),
      });
    } else {
      const lamp = sceneLamp(a, a.config, edges, a.walls);
      if (lamp) lamps.push({ ...lamp, fixture });
    }
  }
  const remaining = new Set(layers.keys());
  function add(
    id,
    sort,
    signature,
    paint,
    x = 0,
    y = 0,
    width = w,
    height = h,
    z = elevation,
    limit = 2560,
  ) {
    remaining.delete(id);
    const key = JSON.stringify([
      level.id,
      x,
      y,
      width,
      height,
      z,
      sort,
      signature,
    ]);
    const old = layers.get(id);
    if (old?.key === key && old.mesh.parent === primary) return;
    dispose(id);
    const ratio = Math.min(1, limit / Math.max(width, height));
    const g = surface(width * ratio, height * ratio);
    g.scale(g.canvas.width / width, g.canvas.height / height);
    g.translate(-x, -y);
    paint(g);
    const texture = PIXI.Texture.from(g.canvas);
    const mesh = new foundry.canvas.primary.PrimarySpriteMesh({ texture });
    layers.set(id, { key, mesh, texture });
    mesh.anchor.set(0, 0);
    mesh.position.set(x, y);
    mesh.width = width;
    mesh.height = height;
    mesh.sortLayer = 500;
    mesh.elevation = z;
    mesh.sort = sort;
    mesh.eventMode = "none";
    primary.addChild(mesh);
  }
  if (base) add("base", -7000, base, (g) => material(g, base, 0, 0, w, h));
  if (layout.floors.length || lamps.length) {
    const shine = lamps.map((l) => [
      l.x,
      l.y,
      l.radius,
      l.rotation,
      l.color,
      l.alpha,
      l.angle,
      l.fixture,
      l.walls,
    ]);
    add("floor", -1, [base, layout.floors, shine, edges], (g) =>
      grounds(g, layout, base, w, h, lamps, true),
    );
  }
  if (layout.parts.length)
    add("structure", 11, layout.parts, (g) => structures(g, layout));
  for (const t of layout.furniture) {
    const im = t.object?.mesh?.texture?.baseTexture?.resource?.source;
    const o = tileModel(t);
    if (!profile(o) || !im || !im.width || !im.height) continue;
    const a = (o.rotation * Math.PI) / 180,
      c = Math.abs(Math.cos(a)),
      s = Math.abs(Math.sin(a));
    const width = o.w * c + o.h * s + 40,
      height = o.w * s + o.h * c + 40;
    add(
      "prop." + t.id,
      t.sort - 0.5,
      [o, direction(o, lamps)],
      (g) => shade(g, o, im, lamps),
      t.x - width / 2,
      t.y - height / 2,
      width,
      height,
      t.elevation,
      384,
    );
  }
  for (const id of remaining) dispose(id);
}
function schedule() {
  if (frame || !canvas?.scene?.getFlag(ID, "plan")) return;
  frame = requestAnimationFrame(() => {
    try {
      artwork();
    } catch (error) {
      clear();
      console.warn("VOLT | Оформление сцены", error);
    }
  });
}
export function registerArt() {
  Hooks.on("canvasTearDown", clear);
  Hooks.on("canvasReady", schedule);
  for (const type of ["Tile", "Wall", "AmbientLight", "Level"]) {
    for (const action of ["create", "update", "delete"])
      Hooks.on(action + type, (d) => {
        if (d.parent === canvas?.scene) schedule();
      });
  }
  Hooks.on("drawTile", schedule);
  Hooks.on("updateScene", (scene, changes) => {
    if (scene === canvas?.scene && changes.environment) schedule();
  });
}
