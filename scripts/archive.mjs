// Read untrusted image archives locally. Never recreate the path stored in a ZIP.
const MB = 1024 ** 2;
const types = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};
const table = Uint32Array.from({ length: 256 }, (_, c) => {
  for (let n = 0; n < 8; n++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  return c >>> 0;
});
function checksum(bytes) {
  let c = 0xffffffff;
  for (const v of bytes) c = table[(c ^ v) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function validate(ok, msg = "Повреждённый или неподдерживаемый ZIP.") {
  if (!ok) throw Error(msg);
}
export async function* unpack(file) {
  validate(file.size <= 384 * MB, "Выберите ZIP до 384 МБ.");
  const arr = new Uint8Array(await file.arrayBuffer()),
    v = new DataView(arr.buffer);
  const u32 = (i) => v.getUint32(i, true),
    u16 = (i) => v.getUint16(i, true);
  let e = arr.length - 22;
  for (; e >= Math.max(0, arr.length - 65557); e--)
    if (u32(e) === 0x06054b50 && e + 22 + u16(e + 20) === arr.length) break;
  validate(
    e >= Math.max(0, arr.length - 65557) && !u32(e + 4) && u16(e + 10) < 10000,
  );
  const start = u32(e + 16);
  validate(start + u32(e + 12) === e);
  let p = start,
    total = 0;
  const accepted = [];
  for (let j = 0; j < u16(e + 10); j++) {
    validate(p + 46 <= e && u32(p) === 0x02014b50);
    const n = u16(p + 28),
      name = new TextDecoder()
        .decode(arr.subarray(p + 46, p + 46 + n))
        .replaceAll("\\", "/");
    const method = u16(p + 10),
      zip = u32(p + 20),
      size = u32(p + 24),
      crc = u32(p + 16),
      off = u32(p + 42),
      flags = u16(p + 8);
    p += 46 + n + u16(p + 30) + u16(p + 32);
    validate(p <= e);
    const ext = name.split(".").pop().toLowerCase();
    if (
      !Object.hasOwn(types, ext) ||
      !/\.(png|jpe?g|webp)$/i.test(name) ||
      /(^\/|:|[\x00-\x1f]|(^|\/)(\.|__MACOSX))/i.test(name)
    )
      continue;
    validate(
      !(flags & 1) && [0, 8].includes(method),
      "Нужен обычный ZIP без пароля.",
    );
    validate(
      (total += size) <= 768 * MB && size <= 48 * MB && accepted.length < 1500,
      "Слишком большой архив. Разделите его на части.",
    );
    validate(
      off + 30 <= start && u32(off) === 0x04034b50 && u16(off + 8) === method,
    );
    const pos = off + 30 + u16(off + 26) + u16(off + 28);
    validate(pos + zip <= start);
    accepted.push({ pos, zip, name, method, size, crc, ext });
  }
  validate(
    accepted.length,
    "В архиве нет PNG, JPEG или WebP. Из вложенных ZIP выберите архив изображений.",
  );
  for (const { pos, zip, name, method, size, crc, ext } of accepted) {
    let raw = arr.subarray(pos, pos + zip);
    if (method === 8) {
      const reader = new Blob([raw])
        .stream()
        .pipeThrough(new DecompressionStream("deflate-raw"))
        .getReader();
      raw = new Uint8Array(size);
      let i = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          validate(i + value.length <= size);
          raw.set(value, i);
          i += value.length;
        }
        validate(i === size);
      } finally {
        await reader.cancel();
      }
    }
    validate(raw.length === size && checksum(raw) === crc);
    const head = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    validate(
      size >= 12 &&
        (ext === "png"
          ? head.getUint32(0) === 0x89504e47 && head.getUint32(4) === 0x0d0a1a0a
          : ext === "webp"
            ? head.getUint32(0) === 0x52494646 &&
              head.getUint32(8) === 0x57454250
            : head.getUint16(0) === 0xffd8),
      "Файл не соответствует типу изображения.",
    );
    const stem =
      name
        .split("/")
        .pop()
        .replace(/\.[^.]+$/, "")
        .replace(/[^\p{L}0-9]+/gu, "-")
        .slice(0, 68) || "image";
    const safe = stem + "-" + crc.toString(16).padStart(8, "0") + "." + ext;
    yield {
      file: new File([raw], safe, { type: types[ext] }),
      count: accepted.length,
    };
  }
}
export const folder = () => "worlds/" + game.world.id + "/volt-maps";
export async function importPack(zip, maps, progress) {
  if (!game.user.isGM) throw Error("Только для мастера.");
  const picker = foundry.applications.apps.FilePicker.implementation;
  const path = folder() + "/" + (maps ? "maps" : "props");
  async function ensure(dir) {
    const files = await picker.browse(
      "data",
      dir.slice(0, dir.lastIndexOf("/")),
    );
    if (!files.dirs.some((s) => s.replace(/\/$/, "") === dir))
      await picker.createDirectory("data", dir);
  }
  await ensure(folder());
  await ensure(path);
  const exists = new Set(
    (await picker.browse("data", path)).files.map((s) =>
      decodeURIComponent(s).split("/").pop(),
    ),
  );
  let saved = 0,
    seen = 0;
  for await (const { file, count } of unpack(zip)) {
    progress(++seen, count);
    if (exists.has(file.name)) continue;
    const im = await createImageBitmap(file, {
      resizeWidth: 48,
      resizeHeight: 48,
    });
    im.close();
    const res = await picker.upload("data", path, file, {}, { notify: false });
    if (!res?.path)
      throw Error("Не удалось записать файл. Проверьте права на загрузку.");
    exists.add(file.name);
    saved++;
  }
  return saved;
}
