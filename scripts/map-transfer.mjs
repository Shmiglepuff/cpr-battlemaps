import { fixtures, powerModes } from "./lighting.mjs";
import { floors, props } from "./plan.mjs";
import { libraryData } from "./rooms.mjs";
import { pack, readPack, installImages } from "./transfer-archive.mjs";

function check(valid, message = "Проверьте данные батлмапы VOLT.") {
  if (!valid) throw Error(message);
}
function name(value) {
  check(typeof value === "string" && value.length <= 512);
  return value;
}
function number(value, min = -65536, max = 65536) {
  check(Number.isFinite(value) && value >= min && value <= max);
  return value;
}
function integer(value, min, max) {
  check(Number.isInteger(value));
  return number(value, min, max);
}
function material(base) {
  check(typeof base === "string" && Object.hasOwn(floors, base));
  return base;
}
function booleans(from, to, keys) {
  for (const k of keys) {
    if (from[k] === undefined) continue;
    check(typeof from[k] === "boolean");
    to[k] = from[k];
  }
}

// Rebuild the editor model field by field. In particular, wall and light
// options flow into Foundry documents when the imported plan is published.
function line(o, out) {
  if (o.bathroomAt !== undefined) out.bathroomAt = number(o.bathroomAt);
  if (!o.wall) return;
  check(typeof o.wall === "object" && !Array.isArray(o.wall));
  const wall = {};
  for (const key of ["move", "sight", "sound", "light", "dir", "door", "ds"]) {
    if (o.wall[key] !== undefined) wall[key] = integer(o.wall[key], 0, 255);
  }
  out.wall = wall;
}

function lamp(o, out) {
  check(/^#[a-f0-9]{6}$/i.test(name(o.color)));
  out.color = o.color;
  out.radius = number(o.radius, 0);
  if (o.fixture !== undefined) {
    check(typeof o.fixture === "string" && Object.hasOwn(fixtures, o.fixture));
    out.fixture = o.fixture;
  }
  if (!o.light) return;
  const light = {};
  check(typeof o.light === "object" && !Array.isArray(o.light));
  for (const key of ["alpha", "bright", "dim", "angle", "attenuation"]) {
    if (o.light[key] !== undefined) light[key] = number(o.light[key]);
  }
  booleans(o.light, light, ["walls"]);
  out.light = light;
}

function furnishing(o, out, asset) {
  check(out.w > 0 && out.h > 0);
  if (o.shadowHeight !== undefined)
    out.shadowHeight = integer(o.shadowHeight, 0, 3);
  out.key = name(o.key);
  out.name = name(o.name);
  out.rotation = number(o.rotation ?? 0);
  out.hp = number(o.hp ?? 0, 0, 200);
  if (o.key !== "custom") {
    check(Object.hasOwn(props, o.key) && !o.src && !o.unit);
    out.device = props[o.key][4] || "";
    return;
  }
  out.src = asset(o.src, out.name);
  if (o.hit !== undefined) {
    check(Array.isArray(o.hit) && o.hit.length === 4);
    out.hit = o.hit.map((n) => number(n, 0, 1));
    check(out.hit[2] > out.hit[0] && out.hit[3] > out.hit[1]);
  }
  if (o.unit !== undefined) {
    out.unit = integer(o.unit, 1, 6);
    if (o.choices !== undefined) {
      check(Array.isArray(o.choices) && o.choices.length <= 6);
      out.choices = o.choices.map((choice) => {
        check(choice);
        const apt = integer(choice.apt, 1, 6),
          label = name(choice.label);
        return { apt, label, src: asset(choice.src, label) };
      });
    }
  }
}

function object(o, asset) {
  check(
    o &&
      [
        "prop",
        "light",
        "wall",
        "door",
        "room",
        "floor",
        "block",
        "rain",
      ].includes(o.type),
    "Неизвестный объект на карте. Проверьте версию VOLT.",
  );
  const out = {
    type: o.type,
    x: number(o.x),
    y: number(o.y),
    w: number(o.w),
    h: number(o.h),
  };
  if (o.name !== undefined) out.name = name(o.name);
  if (o.rotation !== undefined) out.rotation = number(o.rotation);
  if (o.base !== undefined || ["room", "floor"].includes(o.type))
    out.base = material(o.base);
  booleans(o, out, ["baked", "open", "obscures"]);
  if (o.type === "prop") furnishing(o, out, asset);
  if (o.type === "door" || o.type === "wall") line(o, out);
  if (o.type === "light") lamp(o, out);
  return out;
}

function planCopy(plan, asset) {
  check(
    plan &&
      Array.isArray(plan.levels) &&
      plan.levels.length >= 1 &&
      plan.levels.length <= 8,
    "В батлмапе должно быть от одного до восьми этажей.",
  );
  check(name(plan.name).trim(), "Укажите название батлмапы.");
  const copy = {
    name: plan.name,
    pin: name(plan.pin ?? ""),
    cols: integer(plan.cols, 1, 512),
    rows: integer(plan.rows, 1, 512),
  };
  if (plan.power !== undefined) {
    check(
      typeof plan.power === "string" && Object.hasOwn(powerModes, plan.power),
    );
    copy.power = plan.power;
  }
  let count = 0;
  copy.levels = plan.levels.map((level) => {
    check(level && Array.isArray(level.items));
    count += level.items.length;
    check(
      count <= 10000,
      "В одной батлмапе можно перенести до 10 000 объектов.",
    );
    const bg = level.bg ?? "";
    check(["", "club", "vip"].includes(bg));
    const out = { name: name(level.name), base: material(level.base), bg };
    if (level.art) out.art = asset(level.art, "Фон · " + out.name);
    out.items = level.items.map((item) => object(item, asset));
    return out;
  });
  return copy;
}

// VOLT art is resolved by catalogue ID. All other images, including every
// switchable apartment layout, travel inside the ZIP.
export async function exportMap(plan, progress) {
  const { builtin } = await libraryData();
  const ids = new Map(builtin.map((a) => [a.src, "builtin/" + a.id]));
  return pack(
    "map",
    (image) => ({
      plan: planCopy(plan, (src, label) => ids.get(src) ?? image(src, label)),
    }),
    progress,
  );
}

export async function readMap(zip, progress) {
  const { builtin } = await libraryData();
  const sources = new Map(builtin.map((a) => ["builtin/" + a.id, a.src]));
  const { data: plan, files } = await readPack(
    "map",
    zip,
    (info, image) =>
      planCopy(info.plan, (ref) => sources.get(ref) ?? image(ref)),
    progress,
  );
  return { plan, files };
}

export function installMap(files, progress) {
  return installImages("map", files, progress);
}
