import { club } from "./plan.mjs";
import { built, getPlan, publish } from "./scene.mjs";
import { exportMap, readMap, installMap } from "./map-transfer.mjs";

const escape = (text) => foundry.utils.escapeHTML(String(text));
const prompt = (options) =>
  foundry.applications.api.DialogV2.prompt({
    position: { width: 460 },
    rejectClose: false,
    ...options,
  });

function summary(plan) {
  const floors = plan.levels.map(({ items, name }) => {
    const count = items.filter(
      (o) => o.type === "prop" && !["entry", "stairs", "smoke"].includes(o.key),
    ).length;
    return `<div><span>${escape(name)}</span><span>${count}</span><span>${items.length}</span></div>`;
  });
  return `<p>${plan.cols} × ${plan.rows} клеток · Этажей ${floors.length}</p>
    <div class="vb-map-levels"><div><strong>Этаж</strong><strong>Предметы</strong><strong>Все объекты</strong></div>${floors.join("")}</div>`;
}

async function download(editor, progress) {
  const scenes = built();
  const maps = [editor.plan, ...scenes.map(getPlan)];
  const labels = [
    "Черновик · " + editor.plan.name,
    ...scenes.map(
      (s) =>
        s.name + " · " + new Date(s._stats.createdTime).toLocaleString("ru-RU"),
    ),
  ];
  const selected = await prompt({
    window: { title: "Экспорт батлмапы" },
    content: `<div class="vb-map-dialog">
      <label>Что экспортировать<select name="mapSource">${labels
        .map((label, i) => `<option value="${i}">${escape(label)}</option>`)
        .join("")}</select></label>
      <div class="vb-map-stats"></div>
      <p>В ZIP войдут все этажи, расстановка предметов, стены, двери, свет и личные изображения карты. Персонажи и записи мастера останутся в мире.</p>
    </div>`,
    render: (_, dialog) => {
      const el = dialog.element,
        source = el.querySelector('[name="mapSource"]');
      const update = () => {
        el.querySelector(".vb-map-stats").innerHTML = summary(
          maps[source.value],
        );
      };
      source.onchange = update;
      update();
    },
    ok: {
      label: "Скачать ZIP",
      callback: (_, b) => maps[b.form.elements.mapSource.value],
    },
  });
  if (!selected) return;
  const blob = await exportMap(structuredClone(selected), progress("Экспорт"));
  const link = document.createElement("a");
  link.download =
    "VOLT-map-" +
    selected.name
      .replace(/[^\p{L}\p{N} _-]+/gu, "-")
      .slice(0, 80)
      .trim() +
    ".zip";
  link.href = URL.createObjectURL(blob);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  ui.notifications.info("Батлмапа готова. Этажей • " + selected.levels.length);
}

function freeName(name) {
  const fold = (s) => s.trim().toLocaleLowerCase("ru");
  const names = new Set(game.scenes.map((s) => fold(s.name)));
  let next = name;
  for (let i = 2; names.has(fold(next)); i++) {
    const suffix = " (" + i + ")";
    next = name.slice(0, 512 - suffix.length).trimEnd() + suffix;
  }
  return next;
}

async function upload(editor, pins, progress) {
  const file = await prompt({
    window: { title: "Импорт батлмапы" },
    content:
      '<p>Выберите ZIP до 768 МБ из раздела «Перенос карты → Экспорт». После проверки можно будет выбрать, как открыть карту.</p><input name="zip" type="file" accept=".zip" required>',
    render: (_, dialog) => {
      dialog.element.querySelector('[name="zip"]').accept = ".zip";
    },
    ok: {
      label: "Проверить ZIP",
      callback: (_, b) => b.form.elements.zip.files[0],
    },
  });
  if (!file) return;
  const { plan, files } = await readMap(file, progress("Проверка"));
  if (!editor.root.isConnected) return;
  const previous = editor.snapshot();
  const dirty = previous !== JSON.stringify(getPlan(editor.source) ?? club());
  const incomplete = plan.levels.at(-1).items.some((o) => o.key === "stairs");
  const missingPin = plan.pin && !pins.some((p) => p.id === plan.pin);
  if (missingPin) plan.pin = "";
  const result = await prompt({
    window: { title: "Импорт батлмапы" },
    content: `<div class="vb-map-dialog">
      <label>Название карты<input type="text" name="mapName" maxlength="512" value="${escape(freeName(plan.name))}" required></label>
      ${summary(plan)}
      <p>Файлов изображений в ZIP • ${files.size}</p>
      ${missingPin ? "<p>В этом мире нет исходной точки Найт-Сити. Карта откроется без привязки.</p>" : ""}
      ${incomplete ? "<p>На верхнем этаже есть лестница. Откройте черновик и уберите лестницу с этого этажа перед созданием сцены.</p>" : ""}
      <label>После импорта<select name="destination">
      ${incomplete ? "" : '<option value="open">Создать сцену и открыть в VOLT</option><option value="save">Создать сцену и оставить текущий черновик</option>'}
      <option value="draft">Открыть в VOLT как черновик</option></select></label>
      <p class="vb-map-note" role="status"></p></div>`,
    render: (_, dialog) => {
      const el = dialog.element,
        dest = el.querySelector('[name="destination"]');
      dest.value = incomplete ? "draft" : dirty ? "save" : "open";
      const update = () => {
        el.querySelector(".vb-map-note").textContent =
          dest.value === "save"
            ? "Карта появится в «Моих картах». Активная сцена останется прежней."
            : "Карта заменит текущий черновик. Сохранённые сцены останутся без изменений.";
      };
      dest.onchange = update;
      update();
    },
    ok: {
      label: "Импортировать",
      callback: (_, b) => ({
        name: b.form.elements.mapName.value.trim(),
        mode: b.form.elements.destination.value,
      }),
    },
  });
  if (!result || !editor.root.isConnected) return;
  if (!result.name) throw Error("Укажите название батлмапы.");
  plan.name = freeName(result.name);
  await installMap(files, progress("Загрузка"));
  const scene = result.mode === "draft" ? null : await publish(plan);
  if (
    result.mode !== "save" &&
    editor.root.isConnected &&
    editor.snapshot() === previous
  ) {
    editor.load(plan, scene);
    ui.notifications.info(
      scene
        ? "Батлмапа добавлена в «Мои карты» и открыта в VOLT."
        : "Батлмапа открыта как черновик.",
    );
  } else if (scene) {
    ui.notifications.info(
      "В «Мои карты» добавлена сцена «" + escape(scene.name) + "».",
    );
  } else {
    throw Error("Черновик изменился. Повторите импорт карты.");
  }
}

export async function transferMap(editor, key, pins) {
  if (!game.user.isGM) return;
  const status = editor.q("[data-map-progress]");
  const progress = (action) => {
    status.hidden = false;
    status.textContent = action + "…";
    return (n, total) => {
      status.textContent = action + " • " + n + " / " + total;
    };
  };
  try {
    if (key === "map-export") await download(editor, progress);
    else await upload(editor, pins, progress);
  } finally {
    status.hidden = true;
    status.textContent = "";
  }
}
