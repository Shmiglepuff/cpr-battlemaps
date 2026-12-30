import { folder, manager, unpack, validateImage } from "./archive.mjs";
import { writer } from "./backup.mjs";

const MB = 1024 ** 2;
const directory = (kind) => (kind === "map" ? "battlemaps" : "groups");
function check(ok, message = "Повреждённый архив VOLT.") {
  if (!ok) throw Error(message);
}

async function localImage(src, map) {
  check(
    typeof src === "string" &&
      (map
        ? !/^[/:]|:/.test(src)
        : /^(worlds|modules|systems|assets|icons|tiles|maps|uploads)\//i.test(
            src,
          )) &&
      /\.(png|jpe?g|webp|svg|avif)$/i.test(src) &&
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

// A VOLT ZIP only contains raster images, even for an SVG tile.
async function imageBytes(src, map = false) {
  let blob = await localImage(src, map);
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

// The document contains opaque image references. Never accept an upload path
// or a URL from a portable file, even for nested apartment alternatives.
export async function pack(kind, encode, progress = () => {}) {
  const manifest = "volt-" + kind + ".json",
    format = "volt-" + kind + "/1";
  const images = new Map();
  function image(src, label) {
    check(typeof src === "string" && src.length, "Не найдено изображение.");
    if (!images.has(src)) {
      const ext = src
        .split(".")
        .pop()
        .toLowerCase()
        .replace(/^(avif|svg)$/, "png");
      images.set(src, {
        path: "images/" + (images.size + 1) + "." + ext,
        ext,
        label,
      });
    }
    return images.get(src).path;
  }
  const doc = encode(image);
  const data = new TextEncoder().encode(JSON.stringify({ format, ...doc }));
  check(
    data.length < 8 * MB && images.size < 9999,
    "Слишком много объектов или изображений для одного архива.",
  );
  const zip = writer();
  zip.add(manifest, data);
  let done = 0;
  for (const [src, { path, ext, label }] of images) {
    let bytes;
    try {
      bytes = await imageBytes(src, kind === "map");
      validateImage(bytes, ext);
      await checkImage(new Blob([bytes]));
    } catch {
      throw Error(
        "Проверьте файл «" +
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
export async function sameFile(src, file) {
  return matches(await imageBytes(src), file);
}

export async function readPack(kind, zip, decode, progress = () => {}) {
  const manifest = "volt-" + kind + ".json",
    format = "volt-" + kind + "/1";
  const paths = new Map(),
    files = new Map();
  let info,
    done = 0;
  for await (const row of unpack(zip, kind)) {
    if (row.name === manifest) {
      check(!info);
      try {
        info = JSON.parse(await row.file.text());
      } catch {
        throw Error("Не удалось прочитать данные VOLT.");
      }
      check(info?.format === format, "Неподдерживаемая версия архива VOLT.");
    } else {
      check(!paths.has(row.name));
      const ext = row.name.split(".").pop();
      const name = "volt-" + row.signature + "." + ext;
      const src = folder() + "/" + directory(kind) + "/" + name;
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
  check(
    info,
    kind === "map"
      ? "В ZIP нет карты VOLT. Используйте «Перенос карты → Экспорт»."
      : "В ZIP нет шаблонов VOLT. Используйте «Шаблоны → Экспорт».",
  );
  const used = new Set();
  const data = decode(info, (path) => {
    check(paths.has(path), "В архиве отсутствует изображение.");
    used.add(path);
    return paths.get(path);
  });
  check(used.size === paths.size);
  // Complete preflight before asking for confirmation or uploading anything.
  for (const file of files.values()) {
    try {
      await checkImage(file);
    } catch {
      throw Error("Не удалось прочитать изображение в архиве VOLT.");
    }
  }
  return { data, files };
}

export async function installImages(
  kind,
  files,
  progress = () => {},
  needed = new Set(files.keys()),
) {
  const { put } = manager();
  let done = 0;
  for (const src of needed) {
    const file = files.get(src);
    if (!(await put(directory(kind) + "/" + file.name, file))) {
      check(
        await sameFile(src, file),
        "В мире уже есть другой файл с таким именем. Импорт остановлен.",
      );
    }
    progress(++done, needed.size);
  }
}
