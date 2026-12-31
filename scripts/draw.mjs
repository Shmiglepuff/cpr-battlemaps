import {
  BASE,
  CELL,
  structure,
  bounds,
  selectionBounds,
  contains,
  prop,
  item,
} from "./plan.mjs";
import { material } from "./materials.mjs";
import { architecture, section } from "./architecture.mjs";
import {
  lampsFor,
  reflections,
  shade,
  illuminate,
  darkness,
} from "./lighting.mjs";
import { paintFloor, paintSight } from "./vision.mjs";
import {
  enclosed,
  envelope,
  isFurnishing,
  moveFrom,
  offset,
} from "./selection.mjs";
const cyan = "#5bf3ef",
  red = "#ff4463";
const images = new Map();
const metres = (pixels) =>
  String(Math.round((pixels * 20) / CELL) / 10).replace(".", ",");
const dimensions = ({ w, h }) =>
  w && h ? `${metres(w)} × ${metres(h)} м` : `${metres(w + h)} м`;

function badge(g, box, text, color, s, board) {
  g.save();
  g.scale(1 / s, 1 / s);
  g.font = '600 12px "Segoe UI", sans-serif';
  const width = Math.ceil(g.measureText(text).width) + 16;
  const x = Math.round(
    Math.max(
      2,
      -board.left + 2,
      Math.min(
        box.x * s,
        board.w * s - width - 2,
        board.el.clientWidth - board.left - width - 2,
      ),
    ),
  );
  const y = Math.round(
    Math.max(
      2,
      -board.top + 2,
      Math.min(box.y * s - 26, board.el.clientHeight - board.top - 24),
    ),
  );
  g.fillStyle = color;
  g.beginPath();
  g.roundRect(x, y, width, 21, 3);
  g.fill();
  g.fillStyle = "#090e18";
  g.fillText(text, x + 8, y + 15);
  g.restore();
}
// Keep the full cell for spawning. Only the editor marker scales with the view.
function entryMarker(o, scale) {
  const size = Math.min(
    CELL * 0.65,
    Math.max(16, Math.min(32, CELL * scale * 0.42)) / scale,
  );
  return { cx: o.x + o.w / 2, cy: o.y + o.h / 2, size };
}
export class Board {
  constructor(editor, el) {
    this.ui = editor;
    this.el = el;
    this.c = el.querySelector("canvas");
    this.ghost = el.querySelector("[data-ghost]");
    this.angle = 0;
    this.ob = new ResizeObserver(() => this.paint());
    this.ob.observe(el);
    this.grid = true;
    this.overlay = false;
    this.preview = null;
    el.oncontextmenu = (e) => e.preventDefault();
    el.onwheel = (e) => {
      e.preventDefault();
      this.zoomBy(e.deltaY < 0 ? 1.18 : 1 / 1.18, e);
    };
    el.onpointerdown = (e) => this.down(e);
    el.onpointermove = (e) => this.move(e);
    el.onpointerup = (e) => this.up(e);
    el.onpointercancel = () => this.cancel();
    el.onpointerleave = el.ondragleave = () => this.hideProp();
    el.ondragover = (e) => {
      if (this.preview) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "none";
        return;
      }
      if (this.key) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        this.showProp(e);
      }
    };
    el.ondrop = (e) => {
      if (this.preview) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (!this.key) return;
      e.preventDefault();
      e.stopPropagation();
      const a = this.ui,
        key = this.key;
      if (key.groupId) return a.templates.place(e, key);
      const obj = this.placement(e);
      this.endDrop();
      if (a.index && key === "entry")
        return ui.notifications.warn("Точка входа задаётся на первом этаже.");
      this.el.focus({ preventScroll: true });
      a.change(() => {
        if (key === "entry")
          a.floor.items = a.floor.items.filter((v) => v.key !== "entry");
        a.floor.items.push(obj);
        a.tool = "select";
        a.selected = obj;
      });
    };
  }
  placement(e) {
    const key = this.key || this.ui.key;
    const p = this.point(e, true, key);
    const o = prop(key, p.x, p.y);
    if (!this.key) o.rotation = this.angle;
    this.clamp(o);
    return o;
  }
  // This layer follows the pointer without redrawing the entire floor.
  showProp(e) {
    this.hover = { clientX: e.clientX, clientY: e.clientY, altKey: e.altKey };
    const key = this.key || this.ui.key;
    if (key.groupId) return this.ui.templates.show(e, key);
    const o = this.placement(e);
    if (o.key === "entry" && this.ui.index) return this.hideProp();
    const img = this.ghost,
      s = this.scale;
    const src = o.src || BASE + o.key + ".svg";
    if (img.getAttribute("src") !== src) img.src = src;
    const marker = o.key === "entry" ? entryMarker(o, s).size : 0;
    img.style.width = (marker || o.w) * s + "px";
    img.style.height = (marker || o.h) * s + "px";
    img.style.left = this.left + (o.x + o.w / 2) * s + "px";
    img.style.top = this.top + (o.y + o.h / 2) * s + "px";
    img.style.transform = `translate(-50%, -50%) rotate(${o.rotation}deg)`;
    img.hidden = false;
  }
  hideProp() {
    this.hover = null;
    this.ghost.hidden = true;
    this.ui.templates.ghost.hidden = true;
  }
  endDrop() {
    this.key = null;
    this.hideProp();
  }
  reset() {
    this.hideProp();
    this.zoom = 1;
    this.dx = 0;
    this.dy = 0;
    this.drag = null;
    this.measure = null;
    this.paint();
  }
  zoomBy(f, e) {
    const z = this.zoom;
    this.zoom = Math.min(5, Math.max(1, z * f));
    const b = this.el.getBoundingClientRect();
    const x = e ? e.clientX - b.left - b.width / 2 : 0,
      y = e ? e.clientY - b.top - b.height / 2 : 0;
    this.dx = x - ((x - this.dx) * this.zoom) / z;
    this.dy = y - ((y - this.dy) * this.zoom) / z;
    if (this.zoom === 1) this.dx = this.dy = 0;
    this.paint();
  }
  point(e, snap = false, obj = null) {
    const b = this.c.getBoundingClientRect(),
      s =
        snap && !e.altKey
          ? this.ui.step || (obj?.src && !obj.unit ? 4 : 32)
          : 1;
    const norm = (a, max) =>
      Math.min(max, Math.max(0, Math.round(a / this.scale / s) * s));
    return {
      x: norm(e.clientX - b.left - this.left, this.w),
      y: norm(e.clientY - b.top - this.top, this.h),
    };
  }
  down(e) {
    if (this.drag || this.ui.busy) return;
    this.hideProp();
    this.el.focus();
    e.preventDefault();
    this.el.setPointerCapture(e.pointerId);
    const a = this.ui,
      p = this.point(e),
      o = this.point(e, true, a.tool === "prop" ? a.key : null),
      t = a.tool;
    if (this.preview && !e.button && !e.shiftKey) {
      const offset = this.preview.observer.grab(p);
      if (offset) {
        this.drag = { observer: this.preview.observer, offset };
        return;
      }
    }
    if (this.preview || e.button || e.shiftKey) {
      this.drag = {
        pan: true,
        click: !e.button && [e.clientX, e.clientY],
        jump: e.shiftKey,
        x: e.clientX - this.dx,
        y: e.clientY - this.dy,
      };
      return;
    }
    if (t === "template") return a.templates.place(e, a.key);
    if (t === "frame") {
      this.drag = { frame: true, origin: p, matches: [] };
      return;
    }
    if (t === "select" || t === "erase") {
      const hits = this.hits(p);
      const i = e.ctrlKey && t === "select" ? hits.indexOf(a.selected) + 1 : 0;
      const obj = hits[i] || hits[0];
      if (t === "erase" || e.ctrlKey || !a.selection.includes(obj))
        a.selected = obj;
      if (obj && t === "erase") {
        a.remove();
        return;
      }
      if (obj && !obj.unit) {
        const group = a.selection.length > 1;
        const target = group ? a.selection.find((v) => v.src) || obj : obj;
        this.drag = {
          target,
          origin: this.point(e),
          starts: a.selection.map(({ x, y }) => ({ x, y })),
          box: envelope(a.selection),
          before: a.checkpoint(),
        };
      }
      a.panel();
      this.paint();
      return;
    }
    if (t === "prop" || t === "light") {
      if (t === "prop" && a.key === "entry" && a.index)
        return ui.notifications.warn("Точка входа задаётся на первом этаже.");
      const obj =
        t === "prop"
          ? this.placement(e)
          : item("light", o.x, o.y, 0, 0, { color: a.color, radius: a.radius });
      a.change(() => {
        if (obj.key === "entry")
          a.floor.items = a.floor.items.filter((v) => v.key !== "entry");
        a.floor.items.push(obj);
        a.selected = obj;
      });
      return;
    }
    this.drag = { origin: o, tool: t };
  }
  hits(p) {
    const hits = this.ui.floor.items
      .filter((v) => {
        if (v.key === "entry") {
          const { cx, cy, size } = entryMarker(v, this.scale);
          return Math.hypot(p.x - cx, p.y - cy) <= size / 2 + 3 / this.scale;
        }
        return contains(
          v,
          p.x,
          p.y,
          v.src && !v.unit ? Math.min(4, 2 / this.scale) : 9,
        );
      })
      .reverse();
    const priority = (v) =>
      v.unit
        ? 3
        : ["rain", "room", "floor"].includes(v.type)
          ? 4
          : v.type === "block"
            ? 2
            : v.type === "prop" && !v.baked
              ? 0
              : 1;
    return hits.sort((x, y) => priority(x) - priority(y));
  }
  clamp(v) {
    let box = selectionBounds(v);
    if (v.src && !v.unit && (box.w > this.w || box.h > this.h)) {
      const k = Math.min(this.w / box.w, this.h / box.h);
      v.x += (v.w * (1 - k)) / 2;
      v.y += (v.h * (1 - k)) / 2;
      v.w = Math.max(1, Math.floor(v.w * k));
      v.h = Math.max(1, Math.floor(v.h * k));
      box = selectionBounds(v);
    }
    v.x = Math.round(
      v.x + Math.max(-box.x, Math.min(0, this.w - box.x - box.w)),
    );
    v.y = Math.round(
      v.y + Math.max(-box.y, Math.min(0, this.h - box.y - box.h)),
    );
  }
  move(e) {
    if (this.preview) {
      if (this.drag?.observer) {
        this.drag.observer.drag(this.point(e), this.drag.offset);
        return;
      }
      if (!this.drag) {
        this.el.classList.toggle(
          "vb-grab-token",
          !!this.preview.observer.grab(this.point(e)),
        );
        return;
      }
    }
    const d = this.drag,
      a = this.ui,
      pos = this.point(e),
      p = d?.tool ? this.point(e, true) : pos;
    a.q("[data-pos]").textContent =
      `${Math.min(a.plan.cols, Math.floor(pos.x / CELL) + 1)} · ${Math.min(a.plan.rows, Math.floor(pos.y / CELL) + 1)}`;
    if (!d) {
      if ((a.tool === "prop" || a.tool === "template") && !e.buttons)
        this.showProp(e);
      return;
    }
    if (d.pan) {
      if (
        d.click &&
        Math.hypot(e.clientX - d.click[0], e.clientY - d.click[1]) > 4
      )
        d.click = null;
      if (d.click) return;
      this.dx = e.clientX - d.x;
      this.dy = e.clientY - d.y;
      this.paint();
      return;
    }
    const dx = p.x - d.origin.x,
      dy = p.y - d.origin.y;
    if (d.frame) {
      d.area = bounds(item("frame", d.origin.x, d.origin.y, dx, dy));
      d.matches = enclosed(a.floor.items, d.area);
    } else if (d.target) {
      const step = e.altKey ? 1 : a.step || (d.target.src ? 4 : CELL / 2);
      const delta = offset(
        d.box,
        this.w,
        this.h,
        Math.round(dx / step) * step,
        Math.round(dy / step) * step,
      );
      moveFrom(a.selection, d.starts, delta);
    } else {
      const line = d.tool === "wall" || d.tool === "door";
      const rect = bounds(
        item(
          d.tool,
          d.origin.x,
          d.origin.y,
          line && Math.abs(dy) > Math.abs(dx) ? 0 : dx,
          line && Math.abs(dx) >= Math.abs(dy) ? 0 : dy,
        ),
      );
      d.tmp =
        d.tool === "ruler"
          ? item("ruler", d.origin.x, d.origin.y, dx, dy)
          : { type: d.tool, ...rect, base: a.base };
      if (line && d.tool === "door" && !rect.w && !rect.h)
        d.tmp.w = Math.min(CELL, this.w - rect.x);
    }
    this.paint();
  }
  up(e) {
    const d = this.drag,
      a = this.ui;
    if (!d) return;
    this.move(e);
    this.drag = null;
    if (d.observer) return;
    if (d.frame) {
      a.selection = d.matches;
      a.tool = "select";
      a.panel();
      this.paint();
      return;
    }
    if (d.target) {
      if (a.snapshot() !== d.before.plan) a.commit(d.before);
      return;
    }
    if (d.pan) {
      if (d.click && this.preview)
        this.preview.observer.move(this.point(e), d.jump);
      else if (d.click && a.tool === "select")
        a.toggleItem(this.hits(this.point(e)).find(isFurnishing));
      return;
    }
    const o = d.tmp;
    if (o.type === "ruler") {
      this.measure = o;
      this.paint();
      return;
    }
    if (
      o.type === "wall" || o.type === "door"
        ? o.w + o.h < 8
        : Math.min(o.w, o.h) < 12
    ) {
      this.paint();
      return;
    }
    a.change(() => {
      a.floor.items.push(o);
      a.selected = o;
    });
  }
  cancel() {
    this.hideProp();
    if (this.drag?.target)
      moveFrom(this.ui.selection, this.drag.starts, { x: 0, y: 0 });
    this.drag = null;
    this.measure = null;
    this.paint();
  }
  img(name) {
    if (!images.has(name)) {
      if (images.size > 180) {
        for (const [k, v] of images)
          if (
            k.startsWith("@") &&
            v.complete &&
            !this.ui.floor.items.some((o) => o.src === k.slice(1)) &&
            !this.preview?.observer?.frame?.assets.has(k.slice(1)) &&
            k.slice(1) !== this.ui.floor.art
          ) {
            images.delete(k);
            break;
          }
      }
      const img = new Image();
      img.onload = () => {
        if (this.el.isConnected && !this.imageFrame)
          this.imageFrame = requestAnimationFrame(() => {
            this.imageFrame = null;
            this.paint();
          });
      };
      img.src = name.startsWith("@") ? name.slice(1) : BASE + name;
      images.set(name, img);
    }
    const i = images.get(name);
    return i.complete && i.naturalWidth ? i : null;
  }
  paint() {
    const a = this.ui;
    if (!this.el.isConnected || !a.plan || !a.floor) return;
    const { clientWidth: w, clientHeight: h } = this.el,
      pr = Math.min(2, window.devicePixelRatio || 1);
    if (w < 20 || h < 20) return;
    const c = this.c;
    if (c.width !== Math.round(w * pr) || c.height !== Math.round(h * pr)) {
      c.width = Math.round(w * pr);
      c.height = Math.round(h * pr);
    }
    const g = c.getContext("2d");
    g.setTransform(pr, 0, 0, pr, 0, 0);
    g.clearRect(0, 0, w, h);
    const W = (this.w = a.plan.cols * CELL),
      H = (this.h = a.plan.rows * CELL);
    const s = (this.scale = Math.min((w - 18) / W, (h - 18) / H) * this.zoom);
    this.dx = Math.max((-W * s) / 2, Math.min(this.dx, (W * s) / 2));
    this.dy = Math.max((-H * s) / 2, Math.min(this.dy, (H * s) / 2));
    g.translate(
      (this.left = (w - W * s) / 2 + this.dx),
      (this.top = (h - H * s) / 2 + this.dy),
    );
    g.scale(s, s);
    g.save();
    g.beginPath();
    g.rect(0, 0, W, H);
    g.clip();
    const draw = (name, x, y, w, h, ang = 0) => {
      const im = this.img(name);
      if (!im) return;
      g.save();
      g.translate(x + w / 2, y + h / 2);
      g.rotate((ang * Math.PI) / 180);
      g.drawImage(im, -w / 2, -h / 2, w, h);
      g.restore();
    };
    const rect = (o, color, fill = false) => {
      g.strokeStyle = color;
      g.lineWidth = 1.5 / s;
      g.strokeRect(o.x, o.y, o.w, o.h);
      if (fill) {
        g.fillStyle = color + "27";
        g.fillRect(o.x, o.y, o.w, o.h);
      }
    };
    const line = ([x, y, u, v], color, weight) => {
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(u, v);
      g.strokeStyle = color;
      g.lineWidth = weight;
      g.stroke();
    };
    const f = a.floor;
    g.fillStyle = "#151724";
    g.fillRect(0, 0, W, H);
    const pov = this.preview?.observer;
    const frame = pov?.frame;
    const curr = this.preview ? null : this.drag?.tmp;
    const objs = pov?.key ? [] : curr ? [...f.items, curr] : f.items;
    if (pov?.key) {
      if (frame) paintFloor(g, this, frame);
      else {
        g.fillStyle = "#04080e";
        g.fillRect(0, 0, W, H);
      }
    } else {
      const base = f.art || f.bg ? null : f.base;
      if (base) material(g, base, 0, 0, W, H);
      else draw(f.art ? "@" + f.art : f.bg + ".webp", 0, 0, W, H);
      const surfaces = [];
      for (const o of f.items)
        if (o.unit) {
          draw("@" + o.src, o.x, o.y, o.w, o.h);
          surfaces.push(o);
        }
      for (const o of objs)
        if (o.type === "room" || o.type === "floor") {
          material(g, o.base, o.x, o.y, o.w, o.h);
          surfaces.push(o);
        }
      const segments = structure(objs);
      const lamps = lampsFor(objs, segments, a.plan.power);
      reflections(g, lamps, base, surfaces, W, H);
      architecture(g, segments.filter((o) => !o.baked).map(section));
      for (const o of objs) {
        if (o.type !== "prop" || o.baked || o.unit || o.key === "entry")
          continue;
        const name = o.src ? "@" + o.src : o.key + ".svg";
        shade(g, o, this.img(name), lamps);
        draw(name, o.x, o.y, o.w, o.h, o.rotation);
      }
      darkness(g, a.plan.power, W, H);
      illuminate(g, lamps);
      if (!this.preview && this.overlay)
        for (const { c, baked, door } of segments)
          line(
            c,
            door ? "#67fddb" : baked ? red : "#91aabc",
            (door ? 3 : 1.5) / s,
          );
    }
    if (this.preview?.grid ?? this.grid) {
      for (let x = CELL; x < W; x += CELL)
        line([x, 0, x, H], "#d4ebff2a", 0.8 / s);
      for (let y = CELL; y < H; y += CELL)
        line([0, y, W, y], "#d4ebff2a", 0.8 / s);
    }
    for (const o of objs) {
      const { x, y } = o;
      if (o.type === "light" && !this.preview) {
        g.beginPath();
        if (o === a.selected && (o.light?.angle ?? 360) < 360) {
          const dir = (((o.rotation || 0) + 90) * Math.PI) / 180,
            half = (o.light.angle * Math.PI) / 360;
          const len = Math.min((o.radius * CELL) / 2, 80 / s);
          for (const ang of [dir - half, dir + half]) {
            line(
              [x, y, x + len * Math.cos(ang), y + len * Math.sin(ang)],
              "#ffffff98",
              1 / s,
            );
          }
          g.beginPath();
        }
        g.arc(x, y, 5 / s, 0, 7);
        g.fillStyle =
          a.plan.power === "off"
            ? "#192834"
            : a.plan.power === "emergency"
              ? "#ff4925"
              : o.color;
        g.fill();
        g.strokeStyle = "white";
        g.lineWidth = 1 / s;
        g.stroke();
      }
      if (
        !this.preview &&
        this.overlay &&
        (o.type === "block" ||
          o.type === "rain" ||
          (o.baked && o.key === "stairs"))
      )
        rect(o, o.type === "block" ? red : cyan, true);
    }
    const entry =
      !this.preview && objs.find((o) => o.key === "entry" && !o.baked);
    if (entry) {
      const { cx, cy, size } = entryMarker(entry, s);
      draw(
        "entry.svg",
        cx - size / 2,
        cy - size / 2,
        size,
        size,
        entry.rotation,
      );
      if (a.selected === entry) {
        g.beginPath();
        g.arc(cx, cy, size / 2 + 2 / s, 0, Math.PI * 2);
        g.strokeStyle = "#fff153";
        g.lineWidth = 1.5 / s;
        g.stroke();
      }
    }
    if (
      !this.preview &&
      a.selected &&
      a.selected !== entry &&
      !this.drag?.frame
    ) {
      const o = a.selected;
      let { x, y, w, h } = selectionBounds(o);
      if (o.unit) {
        x += CELL;
        y += CELL;
        w -= CELL * 2;
        h -= CELL * 2;
      }
      rect({ x: x - 6, y: y - 6, w: w + 12, h: h + 12 }, "#fff153");
    }
    if (!this.preview && (this.drag?.frame || a.selection.length > 1)) {
      const picking = this.drag?.frame;
      const items = picking ? this.drag.matches : a.selection;
      const box = picking ? this.drag.area : envelope(items);
      if (box) {
        const color = picking ? cyan : "#fff153";
        const pad = picking ? 0 : 5 / s;
        g.save();
        g.shadowColor = "#070b11";
        g.shadowBlur = 3;
        for (const o of items) rect(selectionBounds(o), "#fff153");
        if (!picking) g.setLineDash([6 / s, 4 / s]);
        const frame = {
          x: box.x - pad,
          y: box.y - pad,
          w: box.w + 2 * pad,
          h: box.h + 2 * pad,
        };
        rect(frame, color, !!picking);
        g.restore();
        badge(
          g,
          frame,
          `${items.length} шт.   ·   ${dimensions(box)}`,
          color,
          s,
          this,
        );
      }
    }
    if (curr && curr.type !== "ruler") {
      rect(curr, cyan, true);
      badge(g, curr, dimensions(curr), cyan, s, this);
    }
    const ruler = this.preview
      ? null
      : curr?.type === "ruler"
        ? curr
        : this.measure;
    if (ruler) {
      const { x, y, w, h } = ruler;
      line([x, y, x + w, y + h], "#fff153", 2 / s);
      g.font = `bold ${14 / s}px sans-serif`;
      g.fillStyle = "#fff153";
      g.shadowBlur = 5;
      g.shadowColor = "black";
      g.fillText(
        (Math.hypot(w, h) / 32).toFixed(1) + " м",
        x + w / 2,
        y + h / 2 - 7 / s,
      );
    }
    if (frame) paintSight(g, this, frame);
    g.restore();
    if (this.hover && !this.preview) this.showProp(this.hover);
    a.q('[data-b="fit"]').textContent = Math.round(this.zoom * 100) + "%";
  }
}
