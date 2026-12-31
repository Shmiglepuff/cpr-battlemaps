import { box, ramp } from "./materials.mjs";

export function section({ c: [x, y, u, v], door, wall }) {
  return {
    x,
    y,
    length: Math.hypot(u - x, v - y),
    angle: Math.atan2(v - y, u - x),
    kind: door ? "door" : wall?.sight === 0 ? "glass" : "wall",
    open: !!door?.open,
  };
}
function latch(g, x, on) {
  box(g, "#080f18", x - 5, -9, 10, 18);
  box(g, "#657684", x - 4, -8, 8, 16);
  box(g, "#232e3b", x - 3, -7, 6, 14);
  const color = on ? "#66ffce" : "#ff995d";
  g.save();
  g.shadowColor = color;
  g.shadowBlur = 6;
  for (const y of [-8, 6]) box(g, color, x - 3, y, 6, 2);
  g.restore();
}
function hatch(g, n, open) {
  // The inset rail stays visible when both leaves retract.
  box(g, "#101924", 0, -6, n, 12);
  for (const y of [-5, 3]) {
    box(g, "#707783", 0, y, n, 2);
    box(g, "#313c46", 0, y + 1, n, 1);
  }
  for (let x = 5; x < n - 4; x += 5) box(g, "#425363", x, -2, 2, 4);
  for (const reverse of [false, true]) {
    g.save();
    if (reverse) {
      g.translate(n, 0);
      g.scale(-1, 1);
    }
    const end = open ? Math.min(n * 0.15, 9) : n / 2;
    box(
      g,
      ramp(g, 0, -6, 0, 12, ["#bec7cc", "#5c6873", "#34414a", "#131e2d"]),
      0,
      -6,
      end,
      12,
    );
    box(g, "#141f2c", 0, -3, end, 6);
    for (let x = 7; x < end - 6; x += 11) {
      g.beginPath();
      g.moveTo(x, -3);
      g.lineTo(x + 4, -3);
      g.lineTo(x + 1, 3);
      g.lineTo(x - 3, 3);
      g.closePath();
      g.fillStyle = "#e9b05d";
      g.fill();
    }
    box(g, "#111823", end - 3, -6, 3, 12);
    box(g, "#b2bcc0", end - 3, -5, 1, 9);
    g.restore();
  }
  latch(g, 2, open);
  latch(g, n - 2, open);
}
export function beam(g, kind, n, open) {
  if (kind === "door") {
    hatch(g, n, open);
    return;
  }
  const glass = kind === "glass";
  box(g, "#0a111c", 0, -6, n, 12);
  if (glass) {
    box(
      g,
      ramp(g, 0, -5, 0, 10, ["#c1f7fc", "#387585", "#102739", "#65c4cd"]),
      0,
      -5,
      n,
      10,
    );
    box(g, "#98e6ef", 0, -1, n, 1);
    for (let x = 0; x < n; x += 48) {
      box(g, "#152432", x, -6, 3, 12);
      if (n - x < 20) continue;
      g.save();
      g.translate(x + 12, 0);
      g.transform(1, 0, -0.55, 1, 0, 0);
      box(g, "#d1fcff5f", 0, -5, 4, 10);
      box(g, "#d1fcff8f", 6, -5, 1, 10);
      g.restore();
    }
    return;
  }
  box(
    g,
    ramp(g, 0, -5, 0, 10, [
      "#94a2ad",
      "#38485a",
      "#273648",
      "#182231",
      "#0f1621",
    ]),
    0,
    -5,
    n,
    10,
  );
  box(g, "#556579", 0, 3, n, 1);
  box(g, "#101a29", 0, -2, n, 2);
  for (let x = 0; x < n - 2; x += 64) {
    box(g, "#060a12", x, -5, 2, 10);
    box(g, "#75818e", x + 2, -5, 1, 9);
    if (x + 31 < n) {
      box(g, "#607082", x + 5, -4, 20, 6);
      box(g, "#2b3747", x + 6, -3, 19, 5);
      box(g, "#a4aab0", x + 8, -2, 1.5, 1.5);
      box(g, "#a4aab0", x + 21, -2, 1.5, 1.5);
    }
  }
}
function cap(g, x, y) {
  box(g, "#070c16", x - 7, y - 7, 14, 14);
  box(
    g,
    ramp(g, x - 6, y - 6, 9, 10, ["#95a6b0", "#364454", "#1b2431"]),
    x - 6,
    y - 6,
    12,
    12,
  );
  box(g, "#16202a", x - 4, y - 4, 8, 8);
  box(g, "#374659", x - 3, y - 3, 6, 6);
  box(g, "#aab0af", x - 2, y - 2, 1.5, 1.5);
}
export function architecture(g, segments) {
  const joints = new Map(),
    posts = [];
  for (const a of segments) {
    const { x, y, length: n, angle, kind, open } = a;
    if (kind === "door") posts.push(a);
    else
      for (const i of [0, n]) {
        const u = x + Math.cos(angle) * i,
          v = y + Math.sin(angle) * i;
        joints.set(Math.round(u) + "," + Math.round(v), [u, v]);
      }
    if (open) continue;
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    const d = kind === "glass" ? 11 : 26;
    for (const side of [1, -1]) {
      g.save();
      g.scale(1, side);
      box(
        g,
        ramp(g, 0, 5, 0, d, [
          "#030714bf",
          "#04081554",
          "#06091817",
          "#06091800",
        ]),
        0,
        5,
        n,
        d,
      );
      g.restore();
    }
    g.restore();
  }
  // Darken the corners once, even at T junctions. Draw door posts last.
  for (const [x, y] of joints.values()) {
    const shade = g.createRadialGradient(x, y, 5, x, y, 32);
    shade.addColorStop(0, "#03081392");
    shade.addColorStop(1, "#02061100");
    box(g, shade, x - 32, y - 32, 64, 64);
  }
  function draw(a) {
    g.save();
    g.translate(a.x, a.y);
    g.rotate(a.angle);
    beam(g, a.kind, a.length, a.open);
    g.restore();
  }
  for (const a of segments) if (a.kind !== "door") draw(a);
  for (const [x, y] of joints.values()) cap(g, x, y);
  for (const a of posts) draw(a);
}
