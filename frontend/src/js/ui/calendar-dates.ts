/** ISO civil dates without UTC/local conversion or daylight-saving arithmetic. */
export function todayISO(now = new Date()) {
  return `${String(now.getFullYear()).padStart(4, "0")}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
export function civil(date: string) {
  const [year, month, day] = date.split("-").map(Number),
    d = new Date(0);
  d.setUTCHours(12, 0, 0, 0);
  d.setUTCFullYear(year, month - 1, day);
  return d;
}
export function iso(d: Date) {
  return `${String(d.getUTCFullYear()).padStart(4, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}
export function shiftDay(date: string, count: number) {
  const d = civil(date);
  d.setUTCDate(d.getUTCDate() + count);
  return iso(d);
}
export function shiftMonth(date: string, count: number) {
  const d = civil(date);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + count);
  return iso(d);
}
export function monthBounds(month: string): [string, string] {
  const start = month + "-01";
  return [start, shiftDay(shiftMonth(start, 1), -1)];
}
export function orderedRange(a: string, b: string): [string, string] {
  return a <= b ? [a, b] : [b, a];
}
export function monthCells(month: string) {
  const first = month + "-01",
    offset = (civil(first).getUTCDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) => shiftDay(first, i - offset));
}
export function initialCapital(value: string) { return value.charAt(0).toLocaleUpperCase("es-MX") + value.slice(1); }
export function dateLabel(date: string) {
  return new Intl.DateTimeFormat("es-MX", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).formatToParts(civil(date)).map(part => part.type === "month" ? initialCapital(part.value) : part.value).join("");
}
