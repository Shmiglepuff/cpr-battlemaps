import { folder, manager, unpack, validateImage } from "./archive.mjs";
import { writer } from "./backup.mjs";
import { props } from "./plan.mjs";
import { libraryData } from "./rooms.mjs";
import { isFurnishing } from "./selection.mjs";

const manifest = "volt-templates.json";
const format = "volt-templates/1";
const MB = 1024 ** 2;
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

async function localImage(src) {
  check(
    typeof src === "string" &&
      /^(worlds|modules|systems|assets|icons|tiles|maps|uploads)\/.+\.(png|jpe?g|webp|svg|avif)$/i.test(
        src,
      ) &&
      !/[\\?#\x00-\x1f]|(^|\/)\.\.?(\/|$)|%(25|2f|5c)/i.test(
        decodeURIComponent(src),
      ),
    "Нужно локальное изображение предмета.",
  );
  const res = await fetch(src, {
    cache: "no-store",
    mode: "same-origin",
    redirect: "error",
  });
  check(res.ok, "Не удалось загрузить изображение предмета.");
  const blob = await res.blob();
  check(blob.size <= 48 * MB, "Изображение больше 48 МБ.");
  return blob;
}

// A template ZIP only contains raster images, even for an SVG tile.
async function imageBytes(src) {
  let blob = await localImage(src);
  if (/\.(svg|avif)$/i.test(src)) {
    const img = new Image();
    img.src = URL.createObjectURL(blob);
    try {
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext("2d").drawImage(img, 0, 0);
      blob = await new Promise((resolve) => canvas.toBlob(resolve));
      check(blob);
    } finally {
      URL.revokeObjectURL(img.src);
    }
  }
  return new Uint8Array(await blob.arrayBuffer());
}

async function checkImage(file) {
  const bitmap = await createImageBitmap(file, {
    resizeWidth: 48,
    resizeHeight: 48,
  });
  bitmap.close();
}

export async function exportTemplates(entries, progress = () => {}) {
  const builtins = new Map((await furniture()).map((a) => [a.src, a.id]));
  const images = new Map();
  const templates = groups(entries, (item) => {
    const out = layout(item);
    if (item.key !== "custom") return out;
    const src = item.src;
    check(typeof src === "string" && src.length, "У предмета нет изображения.");
    if (builtins.has(src)) out.builtin = builtins.get(src);
    else {
      if (!images.has(src)) {
        const ext = src
          .split(".")
          .pop()
          .toLowerCase()
          .replace(/^(avif|svg)$/, "png");
        images.set(src, {
          path: "images/" + (images.size + 1) + "." + ext,
          ext,
          label: item.name,
        });
      }
      out.image = images.get(src).path;
    }
    return out;
  });
  const data = new TextEncoder().encode(JSON.stringify({ format, templates }));
  check(
    data.length < 8 * MB && images.size < 9999,
    "Выберите меньше шаблонов для экспорта.",
  );
  const zip = writer();
  zip.add(manifest, data);
  let done = 0;
  for (const [src, { path, ext, label }] of images) {
    let bytes;
    try {
      bytes = await imageBytes(src);
      validateImage(bytes, ext);
      await checkImage(new Blob([bytes]));
    } catch {
      throw Error(
        "Проверьте файл предмета «" +
          foundry.utils.escapeHTML(label) +
          "». Нужен доступный локальный файл до 48 МБ.",
      );
    }
    zip.add(path, bytes);
    progress(++done, images.size);
  }
  return zip.finish();
}

async function matches(bytes, file) {
  if (bytes.length !== file.size) return false;
  const other = new Uint8Array(await file.arrayBuffer());
  return bytes.every((v, i) => v === other[i]);
}
async function sameFile(src, file) {
  return matches(await imageBytes(src), file);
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
  const paths = new Map(),
    files = new Map();
  let info,
    done = 0;
  for await (const row of unpack(zip, "templates")) {
    if (row.name === manifest) {
      check(!info);
      try {
        info = JSON.parse(await row.file.text());
      } catch {
        throw Error("Не удалось прочитать список шаблонов.");
      }
      check(
        info?.format === format,
        "Неподдерживаемая версия архива шаблонов VOLT.",
      );
    } else {
      check(!paths.has(row.name));
      const ext = row.name.split(".").pop();
      const name = "volt-" + row.signature + "." + ext;
      const src = folder() + "/groups/" + name;
      paths.set(row.name, src);
      if (files.has(src)) {
        check(
          await matches(
            new Uint8Array(await row.file.arrayBuffer()),
            files.get(src),
          ),
          "Не удалось различить два изображения в архиве.",
        );
      } else
        files.set(src, new File([row.file], name, { type: row.file.type }));
    }
    progress(++done, row.count);
  }
  check(info, "В ZIP нет шаблонов VOLT. Используйте «Шаблоны → Экспорт».");
  const builtin = new Map((await furniture()).map((a) => [a.id, a.src]));
  const used = new Set();
  const entries = groups(info.templates, (item) => {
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
      check(paths.has(item.image), "В ZIP нет изображения предмета.");
      out.src = paths.get(item.image);
      used.add(item.image);
    }
    return out;
  });
  check(used.size === paths.size);
  // Complete preflight before asking for confirmation or uploading anything.
  for (const file of files.values()) {
    try {
      await checkImage(file);
    } catch {
      throw Error("Не удалось прочитать изображение в архиве шаблонов.");
    }
  }
  const additions = await mergeNames(entries, existing, files);
  return { additions, files, skipped: entries.length - additions.length };
}

export async function installTemplates(selected, files, progress = () => {}) {
  const { put } = manager();
  const needed = new Set(
    selected
      .flatMap((e) => e.items.map((o) => o.src))
      .filter((s) => files.has(s)),
  );
  let done = 0;
  for (const src of needed) {
    const file = files.get(src);
    if (!(await put("groups/" + file.name, file))) {
      check(
        await sameFile(src, file),
        "В мире уже есть другой файл с таким именем. Шаблоны не добавлены.",
      );
    }
    progress(++done, needed.size);
  }
  return selected.map(({ name, items }) => ({
    id: foundry.utils.randomID(),
    name,
    items,
  }));
}
