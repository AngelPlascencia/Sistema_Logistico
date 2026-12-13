import { el } from "./dom";
import {
  todayISO,
  civil,
  shiftDay,
  shiftMonth,
  monthBounds,
  orderedRange,
  monthCells,
  dateLabel,
  initialCapital,
} from "./calendar-dates";
type Mode = "day" | "range" | "month";
type Binding = {
  key: string;
  button: HTMLButtonElement;
  inputs: HTMLInputElement[];
  modes: Mode[];
  read: () => {
    mode: Mode;
    from: string;
    to: string;
  };
  write: (mode: Mode, from: string, to: string) => void;
  optional: boolean;
};
const bindings = new Map<string, Binding>(),
  months = Array.from({ length: 12 }, (_, m) =>
    initialCapital(new Intl.DateTimeFormat("es-MX", { month: "long", timeZone: "UTC" }).format(
      civil(`2026-${String(m + 1).padStart(2, "0")}-01`),
    )),
  );
let active: Binding | null = null,
  mode: Mode = "day",
  from = "",
  to = "",
  view = "",
  waiting = false,
  focusDate = "";
const input = (id: string) => el<HTMLInputElement>(id);
function sourceField(f: HTMLInputElement) {
  f.classList.add("calendar-source");
  f.tabIndex = -1;
  f.dataset.calendarSource = "true";
}
function emit(f: HTMLInputElement) {
  f.dispatchEvent(new Event("input", { bubbles: true }));
  f.dispatchEvent(new Event("change", { bubbles: true }));
}
function trigger(key: string, parent: HTMLElement) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "calendar-trigger";
  button.dataset.action = "calendarOpen";
  button.dataset.calendar = key;
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-controls", "calendarDialog");
  button.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6m10-6v6M3 11h18"/></svg><span></span>';
  parent.append(button);
  return button;
}
export function refreshCalendars() {
  for (const binding of bindings.values()) {
    const value = binding.read(),
      label = !value.from
        ? "Seleccionar fecha"
        : value.mode === "month"
          ? `${months[civil(value.from).getUTCMonth()]} de ${civil(value.from).getUTCFullYear()}`
          : value.mode === "range" && value.to && value.from !== value.to
            ? `${dateLabel(value.from)} — ${dateLabel(value.to)}`
            : dateLabel(value.from);
    const span = binding.button.querySelector("span")!;
    if (span.textContent !== label) span.textContent = label;
    binding.button.disabled =
      binding.inputs.every((f) => f.disabled) ||
      binding.inputs.some((f) => !!f.closest("fieldset:disabled"));
    binding.button.setAttribute(
      "aria-label",
      `${binding.key === "wb-period" ? "Consultar por fecha" : (binding.inputs[0].closest("label")?.firstChild?.textContent?.trim() ?? "Fecha")}: ${label}`,
    );
  }
}
function single(f: HTMLInputElement) {
  if (!f.id || f.dataset.calendarSource) return;
  sourceField(f);
  const wrap = document.createElement("span");
  wrap.className = "calendar-control";
  f.before(wrap);
  wrap.append(f);
  const button = trigger(f.id, wrap);
  bindings.set(f.id, {
    key: f.id,
    button,
    inputs: [f],
    modes: f.type === "month" ? ["month"] : ["day"],
    optional: !f.required,
    read: () => ({
      mode: f.type === "month" ? "month" : "day",
      from: f.value ? (f.type === "month" ? f.value + "-01" : f.value) : "",
      to: f.value
        ? f.type === "month"
          ? monthBounds(f.value)[1]
          : f.value
        : "",
    }),
    write: (_m, a) => {
      f.value = f.type === "month" ? a.slice(0, 7) : a;
      emit(f);
    },
  });
}
export function bindCalendarPeriod(key:string,ids:[string,string],parent:HTMLElement){
 if(!bindings.has(key)){pair(key,ids,parent);refreshCalendars();}
}
function pair(
  key: string,
  ids: [string, string],
  parent: HTMLElement,
  wb = false,
) {
  let selectedMode: Mode = "range";
  const fields = ids.map((id) => input(id));
  for (const f of fields) {
    sourceField(f);
    f.closest("label")!.classList.add("calendar-legacy");
  }
  const label = document.createElement("label");
  label.textContent = "Fecha o periodo";
  label.className = "calendar-period";
  parent.prepend(label);
  const button = trigger(key, label);
  bindings.set(key, {
    key,
    button,
    inputs: fields,
    modes: ["day", "range", "month"],
    optional: !fields.some((f) => f.required),
    read: () => ({
      mode: wb
        ? (input("wb-period-mode").value as Mode)
        : fields[0].value && fields[0].value !== fields[1].value
          ? selectedMode
          : "day",
      from: fields[0].value || fields[1].value,
      to: fields[1].value || fields[0].value,
    }),
    write: (m, a, b) => {
      selectedMode = m;
      fields[0].value = a;
      fields[1].value = b;
      if (wb) {
        input("wb-period-mode").value = m;
        input("wb-day").value = a;
        input("wb-month").value = a.slice(0, 7);
        emit(input("wb-period-mode"));
      } else {
        emit(fields[0]);
        emit(fields[1]);
      }
    },
  });
}
export function openCalendar(key: string) {
  const b = bindings.get(key);
  if (!b || b.button.disabled) return;
  active = b;
  const current = b.read();
  mode = current.mode;
  from = current.from;
  to = current.to;
  waiting = false;
  view = (from || todayISO()).slice(0, 7);
  focusDate = from || todayISO();
  el("calendar-title").textContent =
    b.key === "wb-period" || b.inputs.length > 1
      ? "Seleccionar fecha o periodo"
      : b.inputs[0].closest("label")?.firstChild?.textContent?.trim() ||
        "Seleccionar fecha";
  el("calendar-clear").hidden = !b.optional;
  render();
  const dialog = el<HTMLDialogElement>("calendarDialog");
  if (!dialog.open) dialog.showModal();
  focusDay();
}
function allowed(date: string) {
  return (
    date >= "0001-01-01" &&
    date <= "9999-12-31" &&
    !!active &&
    active.inputs.every(
      (f) =>
        (!f.min || (f.type === "month" ? date.slice(0, 7) : date) >= f.min) &&
        (!f.max || (f.type === "month" ? date.slice(0, 7) : date) <= f.max),
    )
  );
}
function render() {
  if (!active) return;
  const [year, month] = view.split("-").map(Number);
  input("calendar-year").value = String(year);
  input("calendar-month").value = String(month);
  const modes = el("calendar-modes");
  modes.hidden = active.modes.length === 1;
  modes.replaceChildren();
  for (const value of active.modes) {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.action = "calendarMode";
    b.dataset.mode = value;
    b.textContent = {
      day: "Una fecha",
      range: "Periodo",
      month: "Mes completo",
    }[value];
    b.className = mode === value ? "active" : "";
    b.setAttribute("aria-pressed", String(mode === value));
    modes.append(b);
  }
  const navigation = el("calendar-navigation");
  navigation.classList.toggle("month-navigation", mode === "month");
  input("calendar-month").hidden = mode === "month";
  for (const b of navigation.querySelectorAll<HTMLButtonElement>("button")) {
    const label =
      (mode === "month" ? "Año" : "Mes") +
      (b.dataset.step === "-1" ? " anterior" : " siguiente");
    b.title = label;
    b.setAttribute("aria-label", label);
  }
  const grid = el("calendar-grid");
  grid.replaceChildren();
  grid.className = mode === "month" ? "calendar-months" : "calendar-days";
  el("calendar-weekdays").hidden = mode === "month";
  const dates =
      mode === "month"
        ? months.map(
            (_, i) =>
              `${String(year).padStart(4, "0")}-${String(i + 1).padStart(2, "0")}-01`,
          )
        : monthCells(view),
    today = todayISO();
  for (const date of dates) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.action = "calendarPick";
    button.dataset.date = date;
    button.textContent =
      mode === "month"
        ? months[civil(date).getUTCMonth()].slice(0, 3)
        : String(civil(date).getUTCDate());
    const selected =
      mode === "month"
        ? from.slice(0, 7) === date.slice(0, 7)
        : date === from || date === to;
    button.className = [
      selected ? "selected" : "",
      mode !== "month" && date.slice(0, 7) !== view ? "adjacent" : "",
      from && to && date > from && date < to ? "in-range" : "",
    ]
      .filter(Boolean)
      .join(" ");
    button.setAttribute(
      "aria-label",
      mode === "month"
        ? `${months[civil(date).getUTCMonth()]} de ${year}`
        : dateLabel(date),
    );
    button.setAttribute("aria-pressed", String(selected));
    if (
      mode === "month" ? date.slice(0, 7) === today.slice(0, 7) : date === today
    )
      button.setAttribute("aria-current", "date");
    button.disabled = !allowed(date);
    button.tabIndex = date === focusDate ? 0 : -1;
    grid.append(button);
  }
  if (!grid.querySelector('button[tabindex="0"]:not(:disabled)')) {
    const entry = grid.querySelector<HTMLButtonElement>(
      "button:not(:disabled)",
    );
    if (entry) entry.tabIndex = 0;
  }
  el("calendar-selection").textContent = !from
    ? "Selecciona una fecha."
    : mode === "range" && !to
      ? "Ahora selecciona el último día del periodo."
      : mode === "month"
        ? `${dateLabel(monthBounds(from.slice(0, 7))[0])} — ${dateLabel(monthBounds(from.slice(0, 7))[1])}`
        : from === to || !to
          ? dateLabel(from)
          : `${dateLabel(from)} — ${dateLabel(to)}`;
  el<HTMLButtonElement>("calendar-apply").disabled =
    !from || !to || !allowed(from) || !allowed(to);
}
function focusDay() {
  const grid = el("calendar-grid"),
    button =
      grid.querySelector<HTMLButtonElement>(
        `[data-date="${focusDate}"]:not(:disabled)`,
      ) ??
      grid.querySelector<HTMLButtonElement>(
        '[aria-pressed="true"]:not(:disabled)',
      ) ??
      grid.querySelector<HTMLButtonElement>("button:not(:disabled)");
  if (button) {
    button.tabIndex = 0;
    button.focus({ preventScroll: true });
  }
}
export function calendarMode(next: Mode) {
  if (!active?.modes.includes(next)) return;
  mode = next;
  waiting = false;
  if (from) {
    if (mode === "month") [from, to] = monthBounds(from.slice(0, 7));
    else to = from;
  }
  render();
}
export function calendarPick(date: string) {
  if (!allowed(date)) return;
  focusDate = date;
  if (mode === "month") {
    [from, to] = monthBounds(date.slice(0, 7));
  } else if (mode === "range") {
    if (!waiting) {
      from = date;
      to = "";
      waiting = true;
    } else {
      [from, to] = orderedRange(from, date);
      waiting = false;
    }
  } else from = to = date;
  view = date.slice(0, 7);
  render();
  focusDay();
}
export function calendarNavigate(step: number) {
  const next = shiftMonth(view + "-01", step * (mode === "month" ? 12 : 1));
  if (next < "0001-01-01" || next > "9999-12-31") return;
  view = next.slice(0, 7);
  render();
}
export function calendarJump() {
  const year = Number(input("calendar-year").value),
    month = Number(input("calendar-month").value);
  if (
    !Number.isInteger(year) ||
    year < 1 ||
    year > 9999 ||
    month < 1 ||
    month > 12
  )
    return;
  const next = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
  if (next === view) return;
  view = next;
  render();
}
export function calendarToday() {
  view = todayISO().slice(0, 7);
  calendarPick(todayISO());
}
export function closeCalendar() {
  (
    document.getElementById("calendarDialog") as HTMLDialogElement | null
  )?.close();
  active = null;
}
export function applyCalendar(clear = false) {
  if (!active) return;
  const b = active;
  if (!clear && (!from || !to || !allowed(from) || !allowed(to))) return;
  if (clear && !b.optional) return;
  closeCalendar();
  b.write(mode, clear ? "" : from, clear ? "" : to);
  refreshCalendars();
  b.button.focus({ preventScroll: true });
}
export function initCalendars() {
  const dialog = document.createElement("dialog");
  dialog.id = "calendarDialog";
  dialog.className = "calendar-dialog";
  dialog.setAttribute("aria-labelledby", "calendar-title");
  dialog.innerHTML =
    '<div class="calendar-heading"><h2 id="calendar-title">Seleccionar fecha</h2><button type="button" class="icon-button" data-action="calendarClose" aria-label="Cerrar calendario" title="Cerrar calendario">×</button></div><div id="calendar-modes" class="segmented"></div><div id="calendar-navigation" class="calendar-navigation"><button type="button" data-action="calendarNavigate" data-step="-1" aria-label="Mes anterior" title="Mes anterior">‹</button><label class="sr-only" for="calendar-month">Mes</label><select id="calendar-month" data-action="calendarJump" data-event="change"></select><label class="sr-only" for="calendar-year">Año</label><input id="calendar-year" type="number" min="1" max="9999" inputmode="numeric" data-action="calendarJump" data-event="change"><button type="button" data-action="calendarNavigate" data-step="1" aria-label="Mes siguiente" title="Mes siguiente">›</button></div><div id="calendar-weekdays" class="calendar-weekdays" aria-hidden="true"><span>L</span><span>M</span><span>M</span><span>J</span><span>V</span><span>S</span><span>D</span></div><div id="calendar-grid" role="group" aria-label="Fechas"></div><p id="calendar-selection" role="status" aria-live="polite"></p><div class="calendar-footer"><button type="button" class="text-button" data-action="calendarToday">Hoy</button><button id="calendar-clear" type="button" class="text-button" data-action="calendarClear">Limpiar</button><button id="calendar-apply" type="button" class="primary" data-action="calendarApply">Aplicar</button></div>';
  document.body.append(dialog);
  input("calendar-month").innerHTML = months
    .map((name, i) => `<option value="${i + 1}">${name}</option>`)
    .join("");
  if (document.getElementById("wb-from")) {
    for (const id of ["wb-period-mode", "wb-day", "wb-month"]) {
      input(id).closest("label")!.classList.add("calendar-legacy");
      sourceField(input(id));
    }
    pair(
      "wb-period",
      ["wb-from", "wb-to"],
      document.querySelector<HTMLElement>("#wb-controls-card .query-toolbar")!,
      true,
    );
  }
  if (document.getElementById("inv-desde"))
    pair(
      "inv-period",
      ["inv-desde", "inv-hasta"],
      document.querySelector<HTMLElement>(".inventory-filter")!,
    );
  const scan = () => {
    document
      .querySelectorAll<HTMLInputElement>(
        'input[type="date"],input[type="month"]',
      )
      .forEach(single);
    refreshCalendars();
  };
  scan();
  new MutationObserver((records) => {
    if (
      records.some((r) =>
        [...r.addedNodes].some(
          (n) =>
            n instanceof Element &&
            (n.matches('input[type="date"],input[type="month"]') ||
              n.querySelector('input[type="date"],input[type="month"]')),
        ),
      )
    )
      scan();
  }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener("alfaro:dates-refresh", refreshCalendars);
  document.addEventListener("reset", () => queueMicrotask(refreshCalendars));
  for (const type of ["input", "change"])
    document.addEventListener(type, (event) => {
      if (
        event.target instanceof HTMLInputElement &&
        event.target.dataset.calendarSource
      )
        refreshCalendars();
    });
  document.addEventListener(
    "invalid",
    (event) => {
      const f = event.target;
      if (!(f instanceof HTMLInputElement) || !f.dataset.calendarSource) return;
      event.preventDefault();
      if (dialog.open) return;
      const b = [...bindings.values()].find((b) => b.inputs.includes(f));
      if (b) openCalendar(b.key);
    },
    true,
  );
  dialog.addEventListener("close", () => {
    if (!dialog.open) active = null;
  });
  dialog.addEventListener("keydown", (event) => {
    if (
      !(event.target instanceof HTMLButtonElement) ||
      !event.target.dataset.date
    )
      return;
    let next = event.target.dataset.date;
    const day = (civil(next).getUTCDay() + 6) % 7;
    switch (event.key) {
      case "ArrowLeft":
        next = mode === "month" ? shiftMonth(next, -1) : shiftDay(next, -1);
        break;
      case "ArrowRight":
        next = mode === "month" ? shiftMonth(next, 1) : shiftDay(next, 1);
        break;
      case "ArrowUp":
        next = mode === "month" ? shiftMonth(next, -3) : shiftDay(next, -7);
        break;
      case "ArrowDown":
        next = mode === "month" ? shiftMonth(next, 3) : shiftDay(next, 7);
        break;
      case "Home":
        next =
          mode === "month" ? next.slice(0, 4) + "-01-01" : shiftDay(next, -day);
        break;
      case "End":
        next =
          mode === "month"
            ? next.slice(0, 4) + "-12-01"
            : shiftDay(next, 6 - day);
        break;
      case "PageUp":
        next = shiftMonth(next, event.shiftKey || mode === "month" ? -12 : -1);
        break;
      case "PageDown":
        next = shiftMonth(next, event.shiftKey || mode === "month" ? 12 : 1);
        break;
      default:
        return;
    }
    event.preventDefault();
    if (!allowed(next)) return;
    focusDate = next;
    view = next.slice(0, 7);
    render();
    focusDay();
  });
}
