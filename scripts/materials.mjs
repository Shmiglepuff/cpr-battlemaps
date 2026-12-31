// World units are pixels at 64 px/cell. Only the six small repeat tiles are
// rasterized. No scene-size bitmap is needed when editing or zooming.
const tiles = new Map(),
  samples = new Map();
export function surface(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c.getContext("2d");
}
export function random(seed) {
  return () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}
export function ramp(g, x, y, w, h, colors) {
  const grad = g.createLinearGradient(x, y, x + w, y + h);
  colors.forEach((v, i) => grad.addColorStop(i / (colors.length - 1), v));
  return grad;
}
export function box(g, color, x, y, w, h) {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}
function crack(g, r, x, y, n, angle) {
  g.beginPath();
  g.moveTo(x, y);
  for (let i = 0; i < n; i++) {
    const a = angle + (r() - 0.5) * 1.8;
    x += Math.cos(a) * (2 + r() * 6);
    y += Math.sin(a) * (2 + r() * 6);
    g.lineTo(x, y);
    if (i === 4 || r() < 0.08) {
      g.lineTo(x + 6 * r() - 3, y - 6 * r());
      g.lineTo(x + 9 * r() - 4, y - 10 * r());
      g.moveTo(x, y);
    }
  }
  g.save();
  g.translate(0, 0.8);
  g.lineWidth = 0.85;
  g.strokeStyle = "#d6ecff3a";
  g.stroke();
  g.translate(0, -0.8);
  g.strokeStyle = "#090d18b3";
  g.stroke();
  g.restore();
}
function panel(g, r, key, x, y, size) {
  const steel = key === "steel",
    concrete = key === "concrete";
  const tones = steel
    ? ["#47525e", "#33404e", "#293440", "#43505a"]
    : concrete
      ? ["#605e60", "#55555a", "#54555a"]
      : ["#2b3543", "#202938", "#18212d"];
  const gap = concrete ? 1 : 2;
  box(
    g,
    ramp(g, x, y, size * 0.4, size, tones),
    x + gap / 2,
    y + gap / 2,
    size - gap,
    size - gap,
  );
  box(
    g,
    r() > 0.5 ? "#ffffff0a" : "#070b1420",
    x + 1,
    y + 1,
    size - 2,
    size - 2,
  );
  box(g, "#f1f8ff35", x + 1, y + 1, size - 2, 1);
  box(g, "#dbe7fd20", x + 1, y + 1, 1, size - 2);
  box(g, "#02060c55", x + 1, y + size - 2, size - 2, 1);
  if (concrete) {
    if (r() < 0.48)
      crack(g, r, x + r() * size, y + 1, 8 + r() * 12, Math.PI * 0.5);
    for (let i = 0; i < 6; i++)
      box(g, "#1517253b", x + r() * size, y + r() * size, 1 + r() * 2, 1);
    return;
  }
  for (const i of [6, size - 6])
    for (const j of [6, size - 6]) {
      box(g, "#afc4ce80", x + i - 1.5, y + j - 0.5, 3, 3);
      box(g, "#0e1520", x + i - 1.5, y + j - 1.5, 3, 3);
      box(g, "#78838e", x + i - 0.5, y + j - 0.5, 1, 1);
    }
  if (!steel) {
    box(g, "#b2c2d430", x + size * 0.4, y + 2, 12, 1);
    return;
  }
  g.lineWidth = 1;
  g.strokeStyle = "#080d1661";
  g.strokeRect(x + 10.5, y + 10.5, size - 21, size - 21);
  for (let i = 0; i < 140; i++)
    box(
      g,
      "#ced6ed0b",
      x + 2 + r() * (size - 30),
      y + r() * size,
      12 + r() * 16,
      0.6,
    );
  if (r() < 0.38) {
    for (let i = 0; i < 11; i++) {
      box(g, "#adbbcc5c", x + 17 + i * 5, y + 19, 3, 14);
      box(g, "#111823", x + 17 + i * 5, y + 18, 3, 14);
    }
    box(g, "#bca472", x + 81, y + 19, 19, 3);
    box(g, "#acb8bb7a", x + 81, y + 25, 12, 1.5);
  }
}
function plank(g, r, x, y) {
  const w = 128,
    h = 16;
  box(
    g,
    ramp(g, x, y, w, h, ["#412625", "#694033", "#55382f"]),
    x,
    y,
    w - 1,
    h - 1,
  );
  box(g, r() > 0.5 ? "#f8bc6d1a" : "#180f1770", x, y, w - 1, h - 1);
  box(g, "#ffdca833", x, y, w - 1, 0.8);
  for (let n = 0; n < 12; n++) {
    const k = y + 1 + r() * 13;
    g.beginPath();
    g.moveTo(x + 1, k);
    g.bezierCurveTo(x + 15, k + 3 * r(), x + 84, k - r() * 4, x + 126, k);
    g.lineWidth = 0.4 + r() * 0.45;
    g.strokeStyle = r() < 0.5 ? "#1a0d1666" : "#edb48825";
    g.stroke();
  }
  if (r() < 0.24) {
    g.beginPath();
    g.ellipse(x + 20 + r() * 88, y + 8, 6, 1.4, 0, 0, Math.PI * 2);
    g.strokeStyle = "#2e1717aa";
    g.stroke();
  }
}
function generate(key) {
  const side = 512,
    g = surface(side, side),
    r = random(17781);
  box(
    g,
    key === "asphalt" ? "#303440" : key === "red" ? "#562032" : "#141720",
    0,
    0,
    side,
    side,
  );
  if (key === "wood") {
    for (let y = 0; y < side; y += 16)
      for (let x = -((y * 3) % 128); x < side; x += 128) plank(g, r, x, y);
  } else if (key === "red") {
    for (let y = 0; y < side; y += 32)
      for (let x = 0; x < side; x += 32) {
        const shade = (x + y) % 64 ? "#db95531c" : "#00000012";
        box(g, shade, x, y, 32, 32);
        for (let i = 0; i < 32; i += 2) box(g, "#fcbd8112", x + i, y, 0.75, 32);
        g.beginPath();
        g.moveTo(x, y + 16);
        g.lineTo(x + 16, y);
        g.lineTo(x + 32, y + 16);
        g.lineTo(x + 16, y + 32);
        g.closePath();
        g.strokeStyle = "#ec8b7336";
        g.stroke();
        box(g, "#ffb99742", x + 15, y + 15, 2, 2);
      }
  } else if (key === "asphalt") {
    for (let i = 0; i < 12; i++)
      crack(g, r, 50 + r() * 390, 80 + r() * 320, 8 + r() * 14, r() * 6);
    for (let i = 0; i < 26; i++) {
      const x = 58 + r() * 396,
        y = 30 + r() * 452;
      for (let j = 0; j < 21; j++)
        box(
          g,
          "#090d1c24",
          x + r() * 26 - 13,
          y + r() * 6,
          4 + r() * 32,
          1 + r() * 2,
        );
    }
  } else {
    const size = key === "carbon" ? 64 : 128;
    for (let y = 0; y < side; y += size)
      for (let x = 0; x < side; x += size) panel(g, r, key, x, y, size);
  }
  // Seamless low frequency mottling, scratches and pores across the joints.
  for (let i = 0; i < 175; i++) {
    const x = r() * side,
      y = r() * side,
      d = 5 + r() * 72;
    for (const dx of [0, x < 256 ? side : -side])
      for (const dy of [0, y < 256 ? side : -side]) {
        const a = x + dx,
          b = y + dy,
          grad = g.createRadialGradient(a, b, 0, a, b, d);
        grad.addColorStop(0, rampColor(i));
        grad.addColorStop(1, "transparent");
        box(g, grad, a - d, b - d, d * 2, d * 2);
      }
  }
  if (!["red", "wood"].includes(key))
    for (let i = 0; i < 270; i++) {
      const x = r() * side,
        y = r() * side;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (r() - 0.5) * 21, y + (r() - 0.5) * 14);
      g.lineWidth = 0.6;
      g.strokeStyle = r() < 0.5 ? "#b7d4ee42" : "#050b175e";
      g.stroke();
    }
  const img = g.getImageData(0, 0, side, side),
    data = img.data;
  const strength =
    { concrete: 25, steel: 16, carbon: 10, wood: 15, red: 18, asphalt: 30 }[
      key
    ] ?? 15;
  for (let i = 0; i < data.length; i += 4) {
    const grain =
      (r() - 0.5) * strength + (key === "asphalt" && r() < 0.022 ? 26 : 0);
    for (let j = 0; j < 3; j++) data[i + j] += grain;
  }
  g.putImageData(img, 0, 0);
  return g.canvas;
}
function rampColor(i) {
  return i % 3 ? "#08081332" : "#b3c9de1e";
}
function tile(key) {
  if (!tiles.has(key)) tiles.set(key, generate(key));
  return tiles.get(key);
}
export function swatch(key) {
  if (!samples.has(key)) {
    const g = surface(112, 40);
    g.drawImage(tile(key), 0, 0, 200, 72, 0, 0, 112, 40);
    samples.set(key, g.canvas.toDataURL());
  }
  return samples.get(key);
}
export function material(g, key, x, y, w, h) {
  box(g, g.createPattern(tile(key), "repeat"), x, y, w, h);
}
