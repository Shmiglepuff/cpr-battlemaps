import {
  pack,
  readPack,
  sameFile,
  installImages,
} from "./transfer-archive.mjs";
import { props } from "./plan.mjs";
import { libraryData } from "./rooms.mjs";
import { isFurnishing } from "./selection.mjs";

export const fold = (text) =>
  text.trim().toLocaleLowerCase("ru").replaceAll("ё", "е");

function check(ok, message = "Повреждённый архив шаблонов VOLT.") {
  if (!ok) throw Error(message);
}

async function furniture() {
  const { builtin } = await libraryData();
  return builtin.filter((a) => a.cat !== "suites");
}

// Rebuild every prop from allowed fields. Paths, document IDs and device
// behaviour must never be supplied by a file from another world.
function layout(item) {
  check(isFurnishing(item));
  const { key, name, x, y, w, h, rotation = 0, hp = 0, hit } = item;
  check(
    typeof key === "string" && (key === "custom" || Object.hasOwn(props, key)),
  );
  check(typeof name === "string" && name.length <= 512);
  check(
    [x, y, w, h, rotation, hp].every(
      (n) => Number.isFinite(n) && Math.abs(n) <= 65536,
    ),
  );
  check(w >= 1 && h >= 1 && hp >= 0 && hp <= 200);
  const out = { type: "prop", key, name, x, y, w, h, rotation, hp };
  if (item.shadowHeight !== undefined) {
    check(
      Number.isInteger(item.shadowHeight) &&
        item.shadowHeight >= 0 &&
        item.shadowHeight <= 3,
    );
    out.shadowHeight = item.shadowHeight;
  }
  if (hit != null) {
    check(
      Array.isArray(hit) &&
        hit.length === 4 &&
        hit.every((n) => Number.isFinite(n) && n >= 0 && n <= 1),
    );
    check(hit[2] - hit[0] >= 0.001 && hit[3] - hit[1] >= 0.001);
    out.hit = hit;
  }
  return out;
}

function groups(entries, convert) {
  check(Array.isArray(entries) && entries.length);
  const names = new Set();
  let total = 0;
  return entries.map((entry) => {
    check(entry);
    const { name, items } = entry;
    check(
      typeof name === "string" &&
        name.trim() &&
        name.length <= 64 &&
        !names.has(fold(name)),
    );
    names.add(fold(name));
    check(Array.isArray(items) && items.length >= 2);
    total += items.length;
    check(
      total <= 10000,
      "В одном ZIP можно перенести до 10 000 предметов. Выберите меньше шаблонов.",
    );
    return { name: name.trim(), items: items.map(convert) };
  });
}

export async function exportTemplates(entries, progress = () => {}) {
  const builtins = new Map((await furniture()).map((a) => [a.src, a.id]));
  return pack(
    "templates",
    (image) => {
      const templates = groups(entries, (item) => {
        const out = layout(item);
        if (item.key !== "custom") return out;
        const src = item.src;
        check(
          typeof src === "string" && src.length,
          "У предмета нет изображения.",
        );
        if (builtins.has(src)) out.builtin = builtins.get(src);
        else out.image = image(src, item.name);
        return out;
      });
      return { templates };
    },
    progress,
  );
}

// A re-import can also match the original image in the exporting world,
// where its filename differs from our generated destination.
async function sameItems(old, items, files, compared) {
  if (old.length !== items.length) return false;
  if (JSON.stringify(old.map(layout)) !== JSON.stringify(items.map(layout)))
    return false;
  for (let i = 0; i < items.length; i++) {
    const src = items[i].src;
    if (old[i].src === src) continue;
    if (!files.has(src)) return false;
    const key = JSON.stringify([old[i].src, src]);
    if (!compared.has(key))
      compared.set(
        key,
        await sameFile(old[i].src, files.get(src)).catch(() => false),
      );
    if (!compared.get(key)) return false;
  }
  return true;
}

async function mergeNames(incoming, existing, files) {
  const compared = new Map();
  const used = new Map(existing.map((e) => [fold(e.name), e]));
  const reserved = new Set(incoming.map((e) => fold(e.name)));
  const additions = [];
  for (const entry of incoming) {
    let name = entry.name;
    for (let n = 2; ; n++) {
      const current = used.get(fold(name));
      if (
        current &&
        (await sameItems(current.items, entry.items, files, compared))
      )
        break;
      if (!current && (name === entry.name || !reserved.has(fold(name)))) {
        additions.push({ ...entry, name, renamed: name !== entry.name });
        used.set(fold(name), entry);
        break;
      }
      const suffix = " (" + n + ")";
      name = entry.name.slice(0, 64 - suffix.length).trimEnd() + suffix;
    }
  }
  return additions;
}

export async function readTemplates(zip, existing, progress = () => {}) {
  const builtin = new Map((await furniture()).map((a) => [a.id, a.src]));
  const { data: entries, files } = await readPack(
    "templates",
    zip,
    (info, image) => {
      return groups(info.templates, (item) => {
        const out = layout(item);
        check(!Object.hasOwn(item, "src"));
        if (item.key !== "custom") {
          check(!item.image && !item.builtin);
          out.device = props[item.key][4] || "";
        } else if (item.builtin) {
          check(
            !item.image && builtin.has(item.builtin),
            "Встроенный предмет не найден. Проверьте версию VOLT.",
          );
          out.src = builtin.get(item.builtin);
        } else {
          out.src = image(item.image);
        }
        return out;
      });
    },
    progress,
  );
  const additions = await mergeNames(entries, existing, files);
  return { additions, files, skipped: entries.length - additions.length };
}

export async function installTemplates(selected, files, progress = () => {}) {
  const needed = new Set(
    selected
      .flatMap((e) => e.items.map((o) => o.src))
      .filter((s) => files.has(s)),
  );
  await installImages("templates", files, progress, needed);
  return selected.map(({ name, items }) => ({
    id: foundry.utils.randomID(),
    name,
    items,
  }));
}
