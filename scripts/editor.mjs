import { BASE, CELL, ID, props, floors, blank, club } from "./plan.mjs";
import {
  arrange,
  copies,
  envelope,
  isFurnishing,
  moveFrom,
  offset,
  turn,
} from "./selection.mjs";
import {
  getPlan,
  publish,
  built,
  roster,
  hit,
  network,
  enter,
} from "./scene.mjs";
import {
  fixtures,
  heights,
  profile,
  powerModes,
  restsOn,
} from "./lighting.mjs";
import { swatch } from "./materials.mjs";
import { changeUnit } from "./apartments.mjs";
import { Library } from "./catalog.mjs";
import { GroupTemplates } from "./group-templates.mjs";
import { transferMap } from "./map-dialog.mjs";
import { Board } from "./draw.mjs";
import { Observer } from "./pov.mjs";
const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } =
  foundry.applications.api;
const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));
const btn = (key, name, cls = "", active = false) =>
  `<button type="button" class="${active ? "on" : ""}" data-b="${key}" title="${esc(name)}">${cls ? ' <i class="fa-solid fa-' + cls + '"></i>' : ""} ${esc(name)}</button>`;
const option = (id, name, on) =>
  `<option value="${esc(id)}" ${on ? "selected" : ""}>${esc(name)}</option>`;
const tools = {
  select: [
    "Выбор",
    "arrow-pointer",
    "Рамка (M) выделяет предметы. Shift + щелчок меняет состав группы. Ctrl + щелчок выбирает предмет под другим. ПКМ двигает карту.",
  ],
  frame: [
    "Рамка",
    "vector-square",
    "Обведите предметы целиком. Стены, свет, лестницы и вход останутся на месте. Esc отменяет выделение.",
  ],
  room: [
    "Комната",
    "vector-square",
    "Протяните прямоугольник. Появятся пол и четыре стены.",
  ],
  wall: [
    "Стена",
    "grip-lines",
    "Протяните линию по сетке. Alt отключает привязку.",
  ],
  door: [
    "Дверь",
    "door-open",
    "Протяните вдоль стены. Щелчок ставит горизонтальную дверь.",
  ],
  floor: [
    "Пол",
    "fill-drip",
    "Выберите материал. Протяните прямоугольник пола.",
  ],
  light: ["Свет", "lightbulb", "Щёлкните в точке установки источника света."],
  rain: ["Дождь", "cloud-showers-heavy", "Выделите прямоугольник на улице."],
  block: [
    "Преграда",
    "shield-halved",
    "Выделите неподвижную преграду на рисунке.",
  ],
  ruler: [
    "Дистанция",
    "ruler",
    "Протяните между точками выстрела. Расстояние в метрах.",
  ],
  erase: [
    "Ластик",
    "eraser",
    "Нажмите на объект для удаления. Ctrl+Z отменяет действие.",
  ],
};
function alignButton(axis, mode, label) {
  const pos = { start: 3, center: 12, end: 21, spread: 12 }[mode];
  const bar = (width) =>
    pos - (mode === "center" ? width / 2 : mode === "end" ? width : 0);
  const shape =
    mode === "spread"
      ? '<path d="M3 4v16M21 4v16" stroke="currentColor" stroke-width="1.5"/><path d="M6 7h3v10H6zm5 0h2v10h-2zm4 0h3v10h-3z"/>'
      : `<path d="M${pos} 2v20" stroke="currentColor" stroke-width="1.5"/><rect x="${bar(16)}" y="6" width="16" height="4" rx="1"/><rect x="${bar(10)}" y="14" width="10" height="4" rx="1"/>`;
  return `<button type="button" data-b="align-${axis}-${mode}" title="${label}" aria-label="${label}"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><g transform="rotate(${axis === "y" ? 90 : 0} 12 12)">${shape}</g></svg></button>`;
}
function groupPanel(count) {
  return `<div class="vb-group">
    <h3>Выбрано предметов <span>${count}</span></h3>
    <p>Тяните за любой выделенный предмет. Shift + щелчок добавляет или убирает его.</p>
    <div class="vb-edit">${btn("rotate", "На 90°", "rotate")}${btn("duplicate", "Дубль", "clone")}${btn("remove", "Убрать", "trash")}</div>
    ${btn("saveTemplate", "Сохранить шаблон", "bookmark")}
    ${btn("copy", "В буфер • Ctrl+C", "copy")}
    <div class="vb-label">Выровнять</div>
    <div class="vb-align">
      ${alignButton("x", "start", "По левому краю")}
      ${alignButton("x", "center", "По общей вертикали")}
      ${alignButton("x", "end", "По правому краю")}
      ${alignButton("y", "start", "По верхнему краю")}
      ${alignButton("y", "center", "По общей горизонтали")}
      ${alignButton("y", "end", "По нижнему краю")}
    </div>
    ${
      count >= 3
        ? `<div class="vb-label">Равные интервалы</div><div class="vb-align vb-gaps">
      ${alignButton("x", "spread", "Распределить по горизонтали")}
      ${alignButton("y", "spread", "Распределить по вертикали")}
    </div>`
        : ""
    }
    <p class="vb-keys"><kbd>↑ ↓ ← →</kbd> Сдвинуть<br><kbd>Alt</kbd> + стрелка на 1 пиксель</p>
  </div>`;
}
const ask = (title, content, ok, read) =>
  DialogV2.prompt({
    window: { title },
    content,
    ok: { label: ok, callback: (_, b) => read(b.form) },
    rejectClose: false,
  });
export const city = () => game.modules.get("cpr-night-city-map")?.api;
export async function playScene(scene) {
  const list = roster();
  const ids = await ask(
    "Вывести группу",
    `<p>Активировать для всех сцену «${esc(scene.name)}»? Новые токены появятся у точки входа. Уже размещённые останутся на месте.</p>` +
      list
        .map(
          (u) =>
            `<label style="display:block"><input type="checkbox" name="user" value="${u.id}" ${u.active ? "checked" : ""}> ${esc(u.character.name)} · ${esc(u.name)}</label>`,
        )
        .join(""),
    "Начать",
    (form) => new FormData(form).getAll("user"),
  );
  if (!ids) return false;
  await enter(scene, ids);
  return true;
}
export class Editor extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "volt-battlemaps",
    classes: ["volt-editor"],
    window: {
      title: "VOLT  /  Редактор батлмап",
      icon: "fa-solid fa-layer-group",
      resizable: true,
    },
    position: { width: 1250, height: 800 },
  };
  static PARTS = {
    editor: { template: "modules/" + ID + "/templates/editor.hbs" },
  };
  get floor() {
    return this.plan.levels[this.index];
  }
  selection = [];
  // Single-object inspectors and replacements must never edit just one member.
  get selected() {
    return this.selection.length === 1 ? this.selection[0] : null;
  }
  set selected(o) {
    this.selection = o ? [o] : [];
  }
  toggleItem(o) {
    if (!isFurnishing(o)) return;
    const set = new Set(this.selection.filter(isFurnishing));
    if (set.has(o)) set.delete(o);
    else set.add(o);
    this.selection = this.floor.items.filter((v) => set.has(v));
    this.tool = "select";
    this.panel();
    this.board.paint();
  }
  get keyStore() {
    return ID + "." + game.world.id + "." + game.user.id;
  }
  q(s) {
    return this.root.querySelector(s);
  }
  snapshot() {
    return JSON.stringify(this.plan);
  }
  checkpoint() {
    return {
      plan: this.snapshot(),
      index: this.index,
      selection: this.selection.map((o) => this.floor.items.indexOf(o)),
    };
  }
  _onRender(ctx, opts) {
    super._onRender(ctx, opts);
    this.board?.preview?.observer?.close();
    this.board?.ob.disconnect();
    this.root = this.element.querySelector(".vb-root");
    this.base = "carbon";
    this.color = "#00ecff";
    this.radius = 8;
    this.step = 0;
    this.q("[data-tools]").innerHTML = Object.entries(tools)
      .filter(([k]) => k !== "frame")
      .map(([k, [n, i]]) => btn("tool-" + k, n, i))
      .join("");
    this.q("[data-floor]").innerHTML = Object.entries(floors)
      .map(
        ([k, v]) =>
          `<button data-b="base-${k}" title="${v}" style="background-image:url(${swatch(k)})">${v}</button>`,
      )
      .join("");
    this.q("[data-props]").innerHTML = Object.entries(props)
      .map(
        ([k, [n]]) =>
          `<button data-b="prop-${k}" title="${n}"><img alt="" src="${BASE}${k}.svg">${n}</button>`,
      )
      .join("");
    this.root.onclick = (e) => {
      const b = e.target.closest("[data-b]");
      if (b) {
        this.handle(b.dataset.b).catch((err) => {
          console.error(err);
          ui.notifications.error(err.message);
        });
        if (!b.isConnected) this.board.el.focus({ preventScroll: true });
      }
    };
    this.root.onchange = (e) => this.input(e.target);
    this.root.onkeydown = (e) => {
      if (this.board.preview && e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        this.handle("preview");
        return;
      }
      if (e.target.matches("input,select,textarea,[contenteditable]")) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const arrow = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      }[e.code];
      if (
        arrow &&
        !ctrl &&
        !this.board.preview &&
        this.selection.length &&
        !this.selected?.unit &&
        !this.board.drag &&
        !this.busy
      ) {
        e.preventDefault();
        e.stopPropagation();
        const step = e.altKey ? 1 : e.shiftKey ? CELL : this.step || 4;
        this.nudge(arrow[0] * step, arrow[1] * step);
        return;
      }
      const k = e.code,
        cmd = ctrl
          ? {
              KeyD: "duplicate",
              KeyC: "copy",
              KeyV: "paste",
              KeyZ: e.shiftKey ? "redo" : "undo",
              KeyY: "redo",
            }[k]
          : {
              Delete: "remove",
              Backspace: "remove",
              KeyR: "rotate",
              KeyV: "tool-select",
              KeyM: "tool-frame",
              KeyD: "tool-door",
              KeyW: "tool-wall",
              Escape:
                this.board.drag ||
                this.selection.length ||
                this.tool !== "select"
                  ? "cancel"
                  : "",
            }[k];
      if (cmd) {
        e.preventDefault();
        e.stopPropagation();
        this.handle(cmd);
      }
    };
    this.board = new Board(this, this.q(".vb-stage"));
    this.library = new Library(this);
    this.templates = new GroupTemplates(this);
    for (const node of this.root.querySelectorAll("[data-props] button")) {
      node.draggable = true;
      node.ondragstart = (e) => {
        this.board.key = node.dataset.b.slice(5);
        e.dataTransfer.setData("text/plain", this.board.key);
        e.dataTransfer.effectAllowed = "copy";
      };
      node.ondragend = () => this.board.endDrop();
    }
    let state;
    try {
      state = JSON.parse(localStorage.getItem(this.keyStore));
    } catch {}
    const source = this.initial;
    if (source === "club") this.load(club());
    else if (source) this.load(structuredClone(getPlan(source)), source);
    else if (state?.plan?.levels?.length)
      this.load(state.plan, game.scenes.get(state.scene));
    else {
      const saved = built().find((s) => getPlan(s).pin === "nc-dark-matter");
      if (saved) this.load(structuredClone(getPlan(saved)), saved);
      else this.load(club());
    }
    this.initial = null;
  }
  _onClose(opts) {
    this.board?.preview?.observer?.close();
    this.board?.ob.disconnect();
    return super._onClose(opts);
  }
  load(plan, source) {
    if (this.board.preview) this.togglePreview();
    this.plan = plan;
    this.source = source;
    this.index = 0;
    this.undo = [];
    this.redo = [];
    this.clipboard = null;
    this.tool = "select";
    this.key = null;
    this.selected = null;
    this.board.reset();
    this.refresh();
  }
  persist() {
    try {
      localStorage.setItem(
        this.keyStore,
        JSON.stringify({ plan: this.plan, scene: this.source?.id }),
      );
      this.q(".vb-state").textContent = "Черновик сохранён на этом ПК";
    } catch {
      this.q(".vb-state").textContent = "Черновик не сохранён. Создайте сцену.";
    }
  }
  commit(before) {
    if (this.snapshot() === before.plan) {
      this.refresh();
      return;
    }
    this.undo.push(before);
    if (this.undo.length > 60) this.undo.shift();
    this.redo = [];
    this.refresh();
  }
  change(fn) {
    const before = this.checkpoint();
    fn();
    this.commit(before);
  }
  nudge(dx, dy) {
    const items = this.selection;
    const d = offset(envelope(items), this.board.w, this.board.h, dx, dy);
    if (d.x || d.y) this.change(() => moveFrom(items, items, d));
  }
  remove() {
    if (!this.selection.length || this.selected?.unit) return;
    this.change(() => {
      const set = new Set(this.selection);
      this.floor.items = this.floor.items.filter((v) => !set.has(v));
      this.selected = null;
    });
  }
  refresh() {
    this.q('[data-field="name"]').value = this.plan.name;
    this.q('[data-field="pin"]').innerHTML =
      option("", "Без привязки", !this.plan.pin) +
      (city()?.getPins() || [])
        .map((p) => option(p.id, p.name, p.id === this.plan.pin))
        .join("");
    this.q("[data-levels]").innerHTML = this.plan.levels
      .map((l, i) => btn("level-" + i, l.name, "", i === this.index))
      .join("");
    this.q("[data-story]").innerHTML = this.plan.levels
      .map((l, i) => option(i, l.name, i === this.index))
      .join("");
    this.q("[data-size]").textContent =
      `${this.plan.cols} × ${this.plan.rows}  /  клетка 2 м`;
    this.q('[data-b="undo"]').disabled = !this.undo.length;
    this.q('[data-b="redo"]').disabled = !this.redo.length;
    this.q('[data-b="grid"]').classList.toggle("on", this.board.grid);
    this.q('[data-b="overlay"]').classList.toggle("on", this.board.overlay);
    const scene = this.source;
    const same = scene && this.snapshot() === JSON.stringify(getPlan(scene));
    this.q('[data-b="publish"]').lastChild.textContent = scene
      ? " Сохранить копию"
      : " Создать сцену";
    this.q("[data-play]").innerHTML = same
      ? btn("view", "Открыть сцену", "map") +
        btn("party", "Вывести группу", "users") +
        btn("net", "Подключить NET", "network-wired") +
        btn("cover", "Урон укрытиям", "burst")
      : "<p>Создайте сцену для игры. В ней появятся стены, свет и двери.</p>";
    this.panel();
    this.board.paint();
    this.persist();
  }
  panel() {
    const o = this.selected,
      key = this.tool,
      name = tools[key]?.[0] || this.key?.label || props[this.key]?.[0];
    const field = (title, k, value, type = "text", extra = "") =>
      `<label>${title}<input type="${type}" data-field="${k}" value="${esc(value)}" ${extra}></label>`;
    if (this.library.target && o !== this.library.target)
      this.library.stopReplace();
    const focus = o?.name || tools[o?.type]?.[0] || name;
    const group = this.selection.length > 1;
    this.q('[data-b="paste"]').hidden = !this.clipboard;
    this.q("[data-clip-count]").textContent =
      this.clipboard?.items.length ?? "";
    const items = this.floor.items;
    const support =
      isFurnishing(o) && items.some((t) => isFurnishing(t) && restsOn(o, t));
    const contents =
      isFurnishing(o) &&
      items
        .slice(items.indexOf(o) + 1)
        .some((t) => isFurnishing(t) && restsOn(t, o));
    const details =
      `<h3>${esc(focus)}</h3><p>${esc(o?.type === "light" ? "Луч направлен вниз при 0°, влево при 90°. Выбор источника задаёт угол луча." : o?.unit ? "Смена планировки обновит перегородки санузла." : tools[key]?.[2] || "Наведите на карту и нажмите R для поворота. Щелчок ставит предмет, Esc завершает расстановку.")}</p>` +
      (o && !o.unit
        ? `<div class="vb-edit">${o.key ? btn("rotate", "На 90°", "rotate") : ""}${o.key === "entry" ? "" : btn("duplicate", "Дубль", "clone")}${btn("remove", "Убрать", "trash")}</div>`
        : "") +
      (isFurnishing(o)
        ? '<label>Высота и тень<select data-field="shadowHeight">' +
          option(
            "",
            "Авто · " + heights[profile({ ...o, shadowHeight: null })],
            o.shadowHeight == null,
          ) +
          heights
            .map((name, i) => option(i, name, o.shadowHeight === i))
            .join("") +
          "</select></label>" +
          (support
            ? btn("support", "Положить на поверхность", "layer-group")
            : "") +
          (contents
            ? btn("together", "Переместить вместе", "up-down-left-right")
            : "") +
          btn("copy", "В буфер • Ctrl+C", "copy")
        : "") +
      (o?.src && !o.unit
        ? '<div class="vb-edit">' +
          btn("front", "Поверх", "angles-up") +
          btn("back", "Под другие", "angles-down") +
          "</div>" +
          btn(
            "replace",
            this.library.target ? "Отменить замену" : "Заменить предмет",
            "repeat",
            !!this.library.target,
          ) +
          field("Угол, °", "angle", o.rotation || 0, "number", 'step="1"') +
          field(
            "Ширина, клеток",
            "scaleWidth",
            +(o.w / 64).toFixed(2),
            "number",
            'min="0.03" max="80" step="0.01"',
          )
        : "") +
      (o?.unit
        ? '<label>Планировка<select data-field="unit">' +
          [1, 2, 3, 4, 5, 6]
            .map((n) => option(n, "Квартира " + n, n === o.unit))
            .join("") +
          "</select></label>"
        : "") +
      (o?.hp
        ? field("Прочность", "hp", o.hp, "number", 'min="1" max="200"')
        : "") +
      (o?.type === "door"
        ? `<label><input type="checkbox" data-field="open" ${o.open ? "checked" : ""}> Открыта</label>`
        : "") +
      (o?.type === "block"
        ? `<label><input type="checkbox" data-field="obscures" ${o.obscures ? "checked" : ""}> Закрывает обзор</label>`
        : "") +
      (o?.type === "light" || key === "light"
        ? '<div class="vb-light-fields">' +
          field("Цвет", "color", o?.color || this.color, "color") +
          field(
            "Радиус, м",
            "radius",
            o?.radius || this.radius,
            "number",
            'min="1" max="40"',
          ) +
          "</div>"
        : "") +
      (o?.type === "light"
        ? '<label>Источник<select data-field="fixture">' +
          Object.entries(fixtures)
            .map(([v, [title]]) =>
              option(v, title, (o.fixture ?? "point") === v),
            )
            .join("") +
          "</select></label>" +
          '<div class="vb-light-fields">' +
          field(
            "Сила, %",
            "intensity",
            Math.round((o.light?.alpha ?? 0.21) * 100),
            "number",
            'min="0" max="100"',
          ) +
          field(
            "Угол луча, °",
            "cone",
            o.light?.angle ?? 360,
            "number",
            'min="1" max="360"',
          ) +
          "</div>" +
          field(
            "Направление, °",
            "direction",
            o.rotation ?? 0,
            "number",
            'min="0" max="359"',
          ) +
          '<label><input type="checkbox" data-field="walls" ' +
          (o.light?.walls === false ? "" : "checked") +
          "> Учитывать стены</label>"
        : "") +
      (isFurnishing(o) && key === "select"
        ? '<p class="vb-keys"><kbd>↑ ↓ ← →</kbd> Сдвинуть<br><kbd>Alt</kbd> + стрелка на 1 пиксель</p>'
        : "");
    this.q("[data-inspect]").innerHTML =
      (key === "template"
        ? this.templates.inspector(this.key)
        : group
          ? groupPanel(this.selection.length)
          : details) +
      '<label>Питание карты<select data-field="power">' +
      Object.entries(powerModes)
        .map(([v, title]) =>
          option(v, title, (this.plan.power ?? "normal") === v),
        )
        .join("") +
      "</select></label>" +
      '<label>Привязка<select data-field="step">' +
      [
        [0, "Авто · по объекту"],
        [64, "Клетка"],
        [32, "½ клетки"],
        [16, "¼ клетки"],
        [8, "⅛ клетки"],
        [4, "1/16 клетки"],
        [1, "Свободно"],
      ]
        .map(([n, t]) => option(n, t, this.step === n))
        .join("") +
      "</select></label>" +
      field(
        "Название этажа",
        "level",
        this.floor.name,
        "text",
        'maxlength="32"',
      );
    this.templates.highlight();
    const frame = this.q('.vb-controls [data-b="tool-frame"]');
    frame.classList.toggle("on", key === "frame");
    frame.setAttribute("aria-pressed", String(key === "frame"));
    this.root.dataset.tool = key;
    for (const b of this.root.querySelectorAll("[data-results] button"))
      b.classList.toggle(
        "on",
        key === "prop" &&
          this.library.entries?.[Number(b.dataset.b.slice(5))] === this.key,
      );
    for (const b of this.root.querySelectorAll(
      "[data-tools] button,[data-props] button,[data-floor] button,[data-catalog] [data-b='tool-select']",
    ))
      b.classList.toggle(
        "on",
        [
          "tool-" + key,
          "prop-" + (key === "prop" ? this.key : ""),
          "base-" + this.base,
        ].includes(b.dataset.b),
      );
  }
  input(t) {
    if (t.hasAttribute("data-story")) {
      this.handle("level-" + t.value);
      this.board.el.focus({ preventScroll: true });
      return;
    }
    if (this.board.preview) {
      if (t.hasAttribute("data-pov"))
        this.board.preview.observer.select(t.value);
      return;
    }
    const k = t.dataset.field;
    if (!k) return;
    if (k === "step") {
      this.step = Number(t.value);
      return;
    }
    if (k === "color") this.color = t.value;
    if (k === "radius")
      this.radius = Math.max(1, Math.min(40, Number(t.value)));
    this.change(() => {
      const o = this.selected;
      if (
        o?.src &&
        !o.unit &&
        k === "angle" &&
        Number.isFinite(t.valueAsNumber)
      ) {
        o.rotation = ((Math.round(t.valueAsNumber) % 360) + 360) % 360;
        this.board.clamp(o);
      }
      if (k === "power") {
        if (t.value === "normal") delete this.plan.power;
        else if (Object.hasOwn(powerModes, t.value)) this.plan.power = t.value;
      }
      if (k === "shadowHeight" && isFurnishing(o)) {
        if (t.value === "") delete o.shadowHeight;
        else o.shadowHeight = Number(t.value);
      }
      if (o?.type === "light") {
        const limit = (min, max) =>
          Math.round(Math.max(min, Math.min(max, Number(t.value))));
        if (k === "direction") o.rotation = limit(0, 359);
        if (["intensity", "cone", "walls", "fixture"].includes(k)) {
          const light = (o.light ??= { dim: o.radius, bright: 0, alpha: 0.21 });
          if (k === "fixture" && Object.hasOwn(fixtures, t.value)) {
            o.fixture = t.value;
            light.angle = fixtures[t.value][1];
          }
          if (k === "intensity") light.alpha = limit(0, 100) / 100;
          if (k === "cone") light.angle = limit(1, 360);
          if (k === "walls") light.walls = t.checked;
        }
      }
      if (k === "pin") this.plan.pin = t.value;
      if (k === "name") this.plan.name = t.value.trim() || this.plan.name;
      if (k === "level") this.floor.name = t.value.trim() || this.floor.name;
      if (o && ["open", "obscures"].includes(k)) o[k] = t.checked;
      if (o?.src && k === "scaleWidth" && Number(t.value) > 0) {
        const f = Math.min(
          Math.max(3, Number(t.value) * 64) / o.w,
          this.board.w / o.w,
          this.board.h / o.h,
        );
        const w = Math.max(2, Math.round(o.w * f)),
          h = Math.max(2, Math.round(o.h * f));
        o.x += (o.w - w) / 2;
        o.y += (o.h - h) / 2;
        o.w = w;
        o.h = h;
        this.board.clamp(o);
      }
      if (o?.unit && k === "unit") {
        const next =
          o.choices?.find((a) => a.apt === Number(t.value)) ||
          this.library.entries?.find((a) => a.apt === Number(t.value));
        if (next) changeUnit(this.floor, o, next);
      }
      if (o && k === "hp") o.hp = Math.max(1, Math.min(200, Number(t.value)));
      if (o && ["color", "radius"].includes(k)) {
        o[k] = this[k];
        if (o.light && k === "radius") {
          o.light.dim = o.radius;
          o.light.bright = Math.min(o.radius, o.light.bright ?? 0);
        }
      }
    });
  }
  // Preview navigation is temporary. Don't refresh, persist or edit the plan.
  togglePreview() {
    const b = this.board,
      saved = b.preview,
      show = !saved;
    const button = this.q('[data-b="preview"]');
    if (show) {
      b.preview = {
        observer: new Observer(this),
        index: this.index,
        zoom: b.zoom,
        dx: b.dx,
        dy: b.dy,
        measure: b.measure,
        grid: b.grid,
      };
      b.key = null;
      b.cancel();
      this.q("[data-preview-name]").textContent = this.plan.name;
    } else {
      saved.observer.close();
      b.preview = null;
      this.index = saved.index;
      b.zoom = saved.zoom;
      b.dx = saved.dx;
      b.dy = saved.dy;
      b.measure = saved.measure;
      b.drag = null;
    }
    this.root.classList.toggle("vb-peek", show);
    button.setAttribute("aria-pressed", String(show));
    button.querySelector("span").textContent = show
      ? "В редактор"
      : "Вид игрока";
    button.querySelector("i").className = show
      ? "fa-solid fa-arrow-left"
      : "fa-solid fa-eye";
    button.title = show
      ? "Вернуться к редактированию • Esc"
      : "Посмотреть карту без маркеров или глазами персонажа";
    button.focus({ preventScroll: true });
    this.syncView();
    if (show) b.reset();
    else b.paint();
  }
  syncView() {
    const b = this.board;
    this.q("[data-story]").value = this.index;
    this.q('[data-b="grid"]').classList.toggle("on", b.preview?.grid ?? b.grid);
    for (const node of this.root.querySelectorAll("[data-levels] button"))
      node.classList.toggle("on", node.dataset.b === "level-" + this.index);
  }
  async handle(key) {
    if (!game.user.isGM || this.busy) return;
    const [kind, v, mode] = key.split("-"),
      a = this.selected,
      b = this.board;
    if (key === "preview") return this.togglePreview();
    if (b.preview) {
      if (kind === "level" && this.plan.levels[Number(v)])
        return b.preview.observer.setFloor(Number(v));
      if (key === "povhome") return b.preview.observer.homePosition();
      if (key === "povrefresh") return b.preview.observer.reloadFog();
      if (key === "grid") {
        b.preview.grid = !b.preview.grid;
        this.syncView();
        b.paint();
        return;
      }
      if (!["plus", "minus", "fit"].includes(key)) return;
    }
    if (key === "cancel") {
      if (b.drag) return b.cancel();
      return this.handle("tool-select");
    }
    if (b.drag && !b.preview) return;
    if (key === "frameTemplate") return this.handle("tool-frame");
    if (kind === "prop" && v === "entry" && this.index !== 0)
      return ui.notifications.info("Выберите первый этаж для входа группы.");
    if (kind === "tool" || kind === "prop") {
      this.selected = null;
      this.tool =
        kind === "prop"
          ? "prop"
          : v === "frame" && this.tool === "frame"
            ? "select"
            : v;
      this.key = v;
      b.angle = 0;
      b.cancel();
      this.panel();
      return;
    }
    if (kind === "base") {
      this.base = v;
      this.panel();
      if (a && ["room", "floor"].includes(a.type))
        this.change(() => (a.base = v));
      else if (!this.floor.bg && !this.selection.length)
        this.change(() => (this.floor.base = v));
      return;
    }
    if (kind === "level") {
      this.index = Number(v);
      this.selected = null;
      b.cancel();
      this.refresh();
      return;
    }
    if (key === "add") {
      if (this.plan.levels.length >= 8)
        return ui.notifications.warn("До восьми этажей.");
      b.cancel();
      this.change(() => {
        this.index = this.plan.levels.length;
        this.selected = null;
        this.plan.levels.push({
          name: "Этаж " + (this.index + 1),
          items: [],
          bg: "",
          base: this.base,
        });
      });
      return;
    }
    if (key === "grid" || key === "overlay") {
      b[key] = !b[key];
      this.refresh();
      return;
    }
    if (key === "plus" || key === "minus") {
      b.zoomBy(key === "plus" ? 1.25 : 0.8);
      return;
    }
    if (key === "fit") {
      b.reset();
      return;
    }
    if (a?.unit && ["duplicate", "rotate"].includes(key)) return;
    if (key === "rotate" && this.tool === "template")
      return this.templates.rotate();
    if (key === "rotate" && this.tool === "prop" && (!a || !b.ghost.hidden)) {
      b.angle = (b.angle + 90) % 360;
      if (b.hover) b.showProp(b.hover);
      return;
    }
    if (
      (key === "front" || key === "back") &&
      a?.src &&
      !a.unit &&
      a.type === "prop"
    ) {
      const items = this.floor.items,
        index = items.indexOf(a);
      if (index < 0) return;
      this.change(() => {
        items.splice(index, 1);
        if (key === "front") items.push(a);
        else items.unshift(a);
      });
      return;
    }
    if (key === "support" && isFurnishing(a)) {
      const items = this.floor.items;
      if (items.some((t) => isFurnishing(t) && restsOn(a, t)))
        this.change(() => {
          items.splice(items.indexOf(a), 1);
          items.push(a);
          a.shadowHeight = 1;
        });
      return;
    }
    if (key === "together" && isFurnishing(a)) {
      const items = this.floor.items;
      this.selection = [
        a,
        ...items
          .slice(items.indexOf(a) + 1)
          .filter((t) => isFurnishing(t) && restsOn(t, a)),
      ];
      this.tool = "select";
      this.panel();
      b.paint();
      return;
    }
    if (key === "remove") {
      this.remove();
      return;
    }
    if (key === "copy") {
      if (!this.selection.length || !this.selection.every(isFurnishing)) return;
      this.clipboard = {
        level: this.index,
        items: structuredClone(this.selection),
      };
      this.panel();
      return;
    }
    if (key === "paste" && !this.clipboard) return;
    if (key === "duplicate" && a?.key === "entry")
      return ui.notifications.info("Можно задать одну точку входа на этаже.");
    if ((key === "duplicate" && this.selection.length) || key === "paste") {
      const clip = key === "paste" ? this.clipboard : null;
      this.change(() => {
        this.selection = copies(
          clip?.items || this.selection,
          b.w,
          b.h,
          !!clip && clip.level !== this.index,
        );
        this.floor.items.push(...this.selection);
        this.tool = "select";
        b.hideProp();
      });
      return;
    }
    if (kind === "align" && this.selection.length > 1) {
      this.change(() => {
        if (!arrange(this.selection, v, mode))
          ui.notifications.info(
            "Для равных интервалов раздвиньте крайние предметы.",
          );
      });
      return;
    }
    if (key === "rotate" && (a?.key || this.selection.length > 1)) {
      this.change(() => {
        if (a) {
          a.rotation = ((a.rotation || 0) + 90) % 360;
          b.clamp(a);
        } else if (!turn(this.selection, b.w, b.h)) {
          ui.notifications.warn(
            "После поворота группа не поместится на карте.",
          );
        }
      });
      return;
    }
    if (key === "undo" || key === "redo") {
      const from = this[key];
      if (!from.length) return;
      this[key === "undo" ? "redo" : "undo"].push(this.checkpoint());
      const state = from.pop();
      this.plan = JSON.parse(state.plan);
      this.index = state.index;
      this.selection = state.selection
        .map((i) => this.floor.items[i])
        .filter(Boolean);
      if (this.selection.length > 1 || this.tool === "template")
        this.tool = "select";
      b.cancel();
      this.refresh();
      return;
    }
    this.busy = true;
    try {
      await this.command(key);
    } finally {
      this.busy = false;
    }
  }
  async command(key) {
    const scene = this.source;
    if (key === "map-export" || key === "map-import")
      return transferMap(this, key, city()?.getPins() || []);
    if (key === "templates") return this.templates.toggle();
    if (key === "closeTemplates") return this.templates.close();
    if (key === "saveTemplate") return this.templates.save();
    if (key.startsWith("template-")) return this.templates.action(key);
    if (key === "replace") return this.library.replaceSelected();
    if (key === "catalog") return this.library.toggle();
    if (key === "zip") return this.library.upload();
    if (key === "backup") return this.library.backup();
    if (key === "restore") return this.library.upload(true);
    if (key === "rescan") return this.library.reload(this.library.filter.value);
    if (key === "prev" || key === "next") {
      this.library.page += key === "prev" ? -1 : 1;
      return this.library.draw();
    }
    if (key.startsWith("pick-")) return this.library.pick(+key.slice(5));
    if (key === "art") {
      const level = this.floor;
      const Picker = foundry.applications.apps.FilePicker.implementation;
      new Picker({
        type: "image",
        current: level.art || "",
        callback: (src) => {
          if (this.floor !== level || !src) return;
          this.change(() => {
            level.art = src;
          });
        },
      }).render({ force: true });
      return;
    }
    if (
      ["new", "club", "library"].includes(key) &&
      (scene
        ? this.snapshot() !== JSON.stringify(getPlan(scene))
        : this.snapshot() !== JSON.stringify(club()))
    ) {
      if (
        !(await DialogV2.confirm({
          window: { title: "Сменить карту?" },
          content:
            "<p>Текущий черновик будет заменён. Созданные сцены сохранятся.</p>",
        }))
      )
        return;
    }
    if (key === "new") {
      const next = await ask(
        "Новая батлмапа",
        `<label>Название<input name="title" value="Новая локация" maxlength="64" required></label><div class="form-group"><label>Ширина в клетках</label><input name="cols" type="number" value="24" min="8" max="80" required></div><div class="form-group"><label>Высота в клетках</label><input name="rows" type="number" value="16" min="8" max="80" required></div>`,
        "Создать",
        (f) =>
          blank(
            f.elements.title.value,
            +f.elements.cols.value,
            +f.elements.rows.value,
            this.base,
          ),
      );
      if (next) this.load(next);
    }
    if (key === "club") this.load(club());
    if (key === "library") {
      const list = built();
      if (!list.length)
        return ui.notifications.info("Сначала создайте сцену в редакторе.");
      const s = await ask(
        "Мои карты",
        '<select name="scene">' +
          list
            .map((s) =>
              option(
                s.id,
                s.name +
                  " · " +
                  new Date(s._stats.createdTime).toLocaleString("ru-RU"),
              ),
            )
            .join("") +
          "</select>",
        "Открыть",
        (f) => game.scenes.get(f.elements.scene.value),
      );
      if (s) this.load(structuredClone(getPlan(s)), s);
    }
    if (key === "publish") {
      const s = await publish(this.plan);
      this.source = s;
      this.refresh();
      this.q(".vb-state").textContent = "Сцена создана. Можно вывести группу.";
      ui.notifications.info("Создана сцена «" + s.name + "»");
    }
    if (key === "view") {
      await scene.view();
      await this.close();
    }
    if (key === "party" && (await playScene(scene))) await this.close();
    if (key === "net") {
      const count = await network(scene);
      ui.notifications.info("Подключено узлов сети • " + count);
    }
    if (key === "cover") {
      const tiles = scene.tiles.filter((t) => t.getFlag(ID, "max"));
      if (!tiles.length)
        return ui.notifications.info("Добавьте укрытие с прочностью.");
      const result = await ask(
        "Укрытия",
        '<select name="cover">' +
          tiles
            .map((t) =>
              option(
                t.id,
                `${t.name} · ${Math.floor(t.x / 64) + 1}, ${Math.floor(t.y / 64) + 1} · ${t.getFlag(ID, "hp")}/${t.getFlag(ID, "max")}`,
              ),
            )
            .join("") +
          '</select><label>Урон (отрицательный для ремонта)<input type="number" name="damage" value="5" min="-200" max="200"></label>',
        "Применить",
        (f) => [f.elements.cover.value, +f.elements.damage.value],
      );
      if (result) {
        const hp = await hit(scene, ...result);
        ui.notifications.info(hp ? "Прочность • " + hp : "Укрытие уничтожено");
      }
    }
  }
}
