import { BASE, ID, CELL, props } from "./plan.mjs";
import { envelope, isFurnishing, moveFrom, turn } from "./selection.mjs";
import {
  fold,
  exportTemplates,
  readTemplates,
  installTemplates,
} from "./template-transfer.mjs";

const setting = "groupTemplates";
const escape = (text) => foundry.utils.escapeHTML(String(text));
const fits = (box, w, h) => box.w <= w + 1e-6 && box.h <= h + 1e-6;
const size = (box) =>
  [box.w, box.h]
    .map((n) =>
      ((n * 2) / CELL).toLocaleString("ru", { maximumFractionDigits: 1 }),
    )
    .join(" × ") + " м";

// Keep only portable props in their original drawing order. The layout has its
// own origin and contains no references to a scene, the clipboard or a floor.
export function captureGroup(items) {
  if (
    !Array.isArray(items) ||
    items.length < 2 ||
    !items.every(
      (o) =>
        isFurnishing(o) &&
        [o.x, o.y, o.w, o.h, o.rotation ?? 0].every(Number.isFinite) &&
        o.w > 0 &&
        o.h > 0 &&
        (o.src ? typeof o.src === "string" : Object.hasOwn(props, o.key)),
    )
  )
    throw Error("Выделите хотя бы два предмета обстановки.");
  const copy = structuredClone(items);
  const box = envelope(copy);
  if (!(box.w > 0 && box.h > 0))
    throw Error("Не удалось определить размеры группы.");
  moveFrom(copy, copy, { x: -box.x, y: -box.y });
  return copy;
}

export function prepareGroup(entry, w, h) {
  const items = structuredClone(entry.items);
  const box = envelope(items);
  if (!fits(box, w, h) && !turn(items, w, h)) return null;
  return { groupId: entry.id, label: entry.name, items, box: envelope(items) };
}

// Clamp the entire footprint once, including rotated objects and image padding.
export function groupPosition(box, point, w, h) {
  const place = (p, edge, length, limit) =>
    Math.max(
      -edge,
      Math.min(Math.round(p - edge - length / 2), limit - edge - length),
    );
  return {
    x: place(point.x, box.x, box.w, w),
    y: place(point.y, box.y, box.h, h),
  };
}

// Both the miniature and the pointer preview use these same relative positions.
function illustrate(node, items, box, onError) {
  const fragment = document.createDocumentFragment();
  for (const o of items) {
    const img = new Image();
    img.draggable = false;
    img.alt = "";
    img.style.left = ((o.x - box.x) / box.w) * 100 + "%";
    img.style.top = ((o.y - box.y) / box.h) * 100 + "%";
    img.style.width = (o.w / box.w) * 100 + "%";
    img.style.height = (o.h / box.h) * 100 + "%";
    img.style.transform = "rotate(" + (o.rotation || 0) + "deg)";
    img.onerror = onError || null;
    img.src = o.src || BASE + o.key + ".svg";
    fragment.append(img);
  }
  node.replaceChildren(fragment);
}

function chooseTemplates(entries, importing, skipped = 0) {
  const rows = entries
    .map(
      (entry) =>
        `<label><input type="checkbox" name="group" checked><span>${escape(entry.name)}</span><small>${entry.renamed ? "Новое имя · " : ""}${entry.items.length} шт.</small></label>`,
    )
    .join("");
  const hint = importing
    ? "Выберите группы для этого мира. Существующие шаблоны и карта останутся без изменений."
    : "Выберите группы для переноса в другой мир. В ZIP войдут изображения предметов из ваших наборов.";
  return foundry.applications.api.DialogV2.prompt({
    window: { title: importing ? "Импорт шаблонов" : "Экспорт шаблонов" },
    position: { width: 440 },
    content: `<div class="vb-template-picker"><p>${hint}</p>
      ${skipped ? `<p>Уже есть в этом мире • ${skipped}</p>` : ""}
      <label><input type="checkbox" name="allGroups" checked>Выбрать все<small></small></label>
      <div class="vb-choices">${rows}</div>
    </div>`,
    render: (_, dialog) => {
      const el = dialog.element;
      const all = el.querySelector('[name="allGroups"]');
      const boxes = [...el.querySelectorAll('[name="group"]')];
      const update = () => {
        const n = boxes.filter((box) => box.checked).length;
        all.checked = n === boxes.length;
        all.indeterminate = n > 0 && !all.checked;
        all.parentElement.querySelector("small").textContent =
          n + " / " + boxes.length;
        el.querySelector('[data-action="ok"]').disabled = !n;
      };
      all.onchange = () => {
        for (const box of boxes) box.checked = all.checked;
        update();
      };
      for (const box of boxes) box.onchange = update;
      update();
    },
    ok: {
      label: importing ? "Добавить в мои шаблоны" : "Скачать ZIP",
      callback: (_, b) => {
        const boxes = b.form.querySelectorAll('[name="group"]');
        return entries.filter((_, i) => boxes[i].checked);
      },
    },
    rejectClose: false,
  });
}

export class GroupTemplates {
  constructor(editor) {
    this.ed = editor;
    this.box = editor.q("[data-templates]");
    this.search = editor.q("[data-template-search]");
    this.search.oninput = () => this.draw();
    this.toggleButton = editor.q('.vb-top [data-b="templates"]');
    this.ghost = editor.q("[data-group-ghost]");
    this.count();
  }
  get entries() {
    return game.settings.get(ID, setting).entries;
  }
  count() {
    this.ed.q("[data-template-count]").textContent = this.entries.length || "";
    this.ed.q('[data-b="template-export"]').disabled = !this.entries.length;
  }
  async write(entries) {
    if (!game.user.isGM) return;
    await game.settings.set(ID, setting, { entries });
    if (!this.ed.root.isConnected) return;
    this.search.value = "";
    this.count();
    if (this.box.hidden) await this.toggle();
    else this.draw();
  }
  async toggle() {
    if (!this.box.hidden) return this.close();
    const ed = this.ed;
    if (!ed.library.box.hidden) await ed.library.toggle();
    ed.q("[data-palette]").hidden = true;
    ed.q(".vb-layout").classList.add("catalog");
    this.box.hidden = false;
    this.toggleButton.classList.add("on");
    this.toggleButton.setAttribute("aria-expanded", "true");
    this.search.value = "";
    this.draw();
  }
  close() {
    const ed = this.ed;
    if (ed.tool === "template") this.cancel();
    this.box.hidden = true;
    this.toggleButton.classList.remove("on");
    this.toggleButton.setAttribute("aria-expanded", "false");
    ed.q("[data-palette]").hidden = false;
    ed.q(".vb-layout").classList.remove("catalog");
  }
  cancel() {
    this.ed.tool = "select";
    this.ed.key = null;
    this.ed.board.cancel();
    this.ed.panel();
  }
  async name(current = "") {
    const next = await foundry.applications.api.DialogV2.prompt({
      window: {
        title: current ? "Переименовать шаблон" : "Сохранить шаблон группы",
      },
      content: `<label>Название шаблона<input name="groupName" value="${escape(current)}" placeholder="Например, обеденная зона" maxlength="64" required autofocus></label>`,
      ok: {
        label: "Сохранить",
        callback: (_, b) => b.form.elements.groupName.value.trim(),
      },
      rejectClose: false,
    });
    if (next === "") ui.notifications.warn("Введите название шаблона.");
    return next;
  }
  async save() {
    const items = captureGroup(this.ed.selection);
    const name = await this.name();
    if (!name) return;
    const entries = this.entries;
    const prior = entries.find((t) => fold(t.name) === fold(name));
    if (
      prior &&
      !(await foundry.applications.api.DialogV2.confirm({
        window: { title: "Заменить шаблон?" },
        content: `<p>Шаблон «${escape(prior.name)}» уже существует. Заменить его новой группой? Расставленные предметы сохранятся.</p>`,
        rejectClose: false,
      }))
    )
      return;
    const id = prior?.id || foundry.utils.randomID();
    await this.write([
      { id, name, items },
      ...entries.filter((t) => t.id !== id),
    ]);
    this.ed.board.el.focus({ preventScroll: true });
  }
  async transfer(action) {
    const hint = this.ed.q("[data-template-hint]");
    const previous = hint.textContent;
    let status;
    const show = (text) => {
      status = text;
      hint.textContent = text;
    };
    const progress = (label) => (n, total) => {
      show(label + " • " + n + " / " + total);
    };
    try {
      if (action === "export") {
        const selected = await chooseTemplates(this.entries, false);
        if (!selected?.length) return;
        show("Подготовка ZIP…");
        const blob = await exportTemplates(selected, progress("Экспорт"));
        const link = document.createElement("a");
        link.download =
          "VOLT-templates-" + new Date().toISOString().slice(0, 10) + ".zip";
        link.href = URL.createObjectURL(blob);
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
        ui.notifications.info("Шаблонов в архиве • " + selected.length);
        return;
      }
      const zip = await foundry.applications.api.DialogV2.prompt({
        window: { title: "Импорт шаблонов" },
        content:
          '<p>Выберите ZIP до 768 МБ, сохранённый в другом мире через «Шаблоны → Экспорт».</p><input name="zip" type="file" accept=".zip" required>',
        render: (_, dialog) => {
          dialog.element.querySelector('[name="zip"]').accept = ".zip";
        },
        ok: {
          label: "Проверить ZIP",
          callback: (_, b) => b.form.elements.zip.files[0],
        },
        rejectClose: false,
      });
      if (!zip) return;
      const current = this.entries;
      show("Проверка ZIP…");
      const { additions, files, skipped } = await readTemplates(
        zip,
        current,
        progress("Проверка"),
      );
      if (!additions.length)
        return ui.notifications.info(
          "Все шаблоны из архива уже есть в этом мире.",
        );
      const selected = await chooseTemplates(additions, true, skipped);
      if (!selected?.length || !this.ed.root.isConnected) return;
      const fresh = await installTemplates(selected, files, progress("Импорт"));
      if (JSON.stringify(current) !== JSON.stringify(this.entries))
        throw Error("Список шаблонов изменился. Повторите импорт.");
      await this.write([...fresh, ...current]);
      ui.notifications.info("Добавлено шаблонов • " + fresh.length);
    } finally {
      if (hint.textContent === status) hint.textContent = previous;
    }
  }
  async action(key) {
    const [, action, id] = key.split("-");
    if (action === "export" || action === "import")
      return this.transfer(action);
    const entry = this.entries.find((t) => t.id === id);
    if (!entry) return this.draw();
    const ed = this.ed;
    if (action === "use") {
      const stamp = this.prepare(entry);
      if (!stamp) return;
      ed.selected = null;
      ed.key = stamp;
      ed.tool = "template";
      ed.board.cancel();
      ed.panel();
      ed.board.el.focus({ preventScroll: true });
    } else if (action === "rename") {
      const name = await this.name(entry.name);
      if (!name || name === entry.name) return;
      if (this.entries.some((t) => t.id !== id && fold(t.name) === fold(name)))
        return ui.notifications.warn("Такое название уже занято.");
      await this.write(
        this.entries.map((t) => (t.id === id ? { ...t, name } : t)),
      );
      if (ed.key?.groupId === id) {
        ed.key.label = name;
        ed.panel();
      }
    } else if (action === "delete") {
      if (
        !(await foundry.applications.api.DialogV2.confirm({
          window: { title: "Удалить шаблон?" },
          content: `<p>Удалить «${escape(entry.name)}» из шаблонов? Предметы на картах останутся.</p>`,
          rejectClose: false,
        }))
      )
        return;
      await this.write(this.entries.filter((t) => t.id !== id));
      if (ed.tool === "template" && ed.key.groupId === id) this.cancel();
    }
  }
  prepare(entry) {
    const { w, h } = this.ed.board;
    const stamp = prepareGroup(entry, w, h);
    if (!stamp)
      ui.notifications.warn(
        "Группа не помещается на карте даже после поворота.",
      );
    return stamp;
  }
  draw() {
    const ed = this.ed;
    const list = ed.q("[data-template-list]");
    const entries = this.entries;
    const query = fold(this.search.value);
    const filtered = entries.filter((t) => fold(t.name).includes(query));
    ed.q("[data-template-hint]").textContent = !entries.length
      ? "Выделите рамкой два или больше предметов. Справа нажмите «Сохранить шаблон»."
      : filtered.length
        ? "Перетащите группу на карту или выберите её и щёлкните на плане."
        : "Шаблонов с таким названием нет.";
    list.replaceChildren();
    for (const t of filtered) {
      const card = document.createElement("div");
      const box = envelope(t.items);
      card.className = "vb-template";
      card.innerHTML = `<button type="button" class="vb-template-use" draggable="true">
        <span class="vb-template-view"><span class="vb-composition"></span></span>
        <strong></strong><small>${t.items.length} шт. · ${size(box)}</small></button>
        <div><button type="button" title="Переименовать" aria-label="Переименовать"><i class="fa-solid fa-pen"></i></button>
        <button type="button" title="Удалить шаблон" aria-label="Удалить шаблон"><i class="fa-solid fa-trash"></i></button></div>`;
      const [use, rename, remove] = card.querySelectorAll("button");
      use.dataset.b = "template-use-" + t.id;
      rename.dataset.b = "template-rename-" + t.id;
      remove.dataset.b = "template-delete-" + t.id;
      use.title = t.name;
      use.querySelector("strong").textContent = t.name;
      const picture = use.querySelector(".vb-composition");
      picture.style.setProperty("--ratio", box.w / box.h);
      illustrate(picture, t.items, box, () => {
        use.disabled = true;
        use.draggable = false;
        use.querySelector("small").textContent = "Нет файла предмета";
      });
      use.ondragstart = (e) => {
        if (ed.busy || ed.board.preview || use.disabled)
          return e.preventDefault();
        const stamp = this.prepare(t);
        if (!stamp) return e.preventDefault();
        ed.board.key = stamp;
        e.dataTransfer.setData("text/plain", t.name);
        e.dataTransfer.effectAllowed = "copy";
      };
      use.ondragend = () => ed.board.endDrop();
      list.append(card);
    }
    list.scrollTop = 0;
    this.highlight();
  }
  highlight() {
    if (this.box.hidden) return;
    this.ed
      .q('[data-b="frameTemplate"]')
      .classList.toggle("on", this.ed.tool === "frame");
    const id = this.ed.tool === "template" && this.ed.key.groupId;
    for (const node of this.box.querySelectorAll(".vb-template-use"))
      node.setAttribute(
        "aria-pressed",
        String(node.dataset.b === "template-use-" + id),
      );
  }
  inspector(stamp) {
    return `<h3>${escape(stamp.label)}</h3><p>${stamp.items.length} шт. · ${size(stamp.box)}</p>
      <p>Щёлкните для вставки. R поворачивает всю группу, Esc отменяет вставку.</p>
      <div class="vb-edit"><button type="button" data-b="rotate"><i class="fa-solid fa-rotate"></i> На 90°</button>
      <button type="button" data-b="cancel"><i class="fa-solid fa-xmark"></i> Отмена</button></div>`;
  }
  rotate() {
    const b = this.ed.board,
      stamp = this.ed.key;
    if (!turn(stamp.items, b.w, b.h))
      return ui.notifications.warn(
        "После поворота группа не поместится на карте.",
      );
    stamp.box = envelope(stamp.items);
    this.ed.panel();
    if (b.hover) this.show(b.hover, stamp);
  }
  position(e, stamp) {
    const b = this.ed.board;
    const p = b.point(
      e,
      true,
      stamp.items.find((o) => o.src),
    );
    return groupPosition(stamp.box, p, b.w, b.h);
  }
  show(e, stamp) {
    const b = this.ed.board,
      ghost = this.ghost,
      box = stamp.box;
    const delta = this.position(e, stamp);
    if (this.lastBox !== box) {
      illustrate(ghost, stamp.items, box);
      this.lastBox = box;
    }
    ghost.style.width = box.w * b.scale + "px";
    ghost.style.height = box.h * b.scale + "px";
    ghost.style.left = b.left + (box.x + delta.x) * b.scale + "px";
    ghost.style.top = b.top + (box.y + delta.y) * b.scale + "px";
    ghost.hidden = false;
  }
  place(e, stamp) {
    const ed = this.ed,
      b = ed.board;
    const items = structuredClone(stamp.items);
    moveFrom(items, items, this.position(e, stamp));
    b.endDrop();
    b.el.focus({ preventScroll: true });
    ed.change(() => {
      ed.floor.items.push(...items);
      ed.selection = items;
      ed.tool = "select";
      ed.key = null;
    });
  }
}
