const DATE = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long" });
const DATE_YEAR = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });
const TIME = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });
const WEEKDAY = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });

export function formatDate(ms: number | null | undefined): string {
  if (!ms) return "Date à définir";
  return DATE.format(new Date(ms));
}

export function formatDateFull(ms: number | null | undefined): string {
  if (!ms) return "Date à définir";
  return DATE_YEAR.format(new Date(ms));
}

export function formatDay(ms: number | null | undefined): string {
  if (!ms) return "Date à définir";
  const text = WEEKDAY.format(new Date(ms));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function formatTime(ms: number | null | undefined): string {
  if (!ms) return "";
  return TIME.format(new Date(ms));
}

export function formatDateInput(ms: number | null | undefined): string {
  if (!ms) return "";
  const date = new Date(ms);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Minuit local d'une date `yyyy-mm-dd`, en millisecondes epoch. */
export function parseDateInput(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  return Number.isNaN(date.getTime()) ? null : date.getTime();
}

export function plural(count: number, singular: string, pluralForm?: string): string {
  return `${count} ${count > 1 ? (pluralForm ?? `${singular}s`) : singular}`;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part.charAt(0).toUpperCase()).join("");
}
