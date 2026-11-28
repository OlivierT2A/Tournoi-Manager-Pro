/**
 * Thème de l'application mobile : blanc, bleu et une touche de jaune, les mêmes
 * valeurs que le site du club pour que les deux se ressemblent.
 */
export const colors = {
  background: "#f7f9ff",
  card: "#ffffff",
  blue: "#2b4ad4",
  blueDark: "#1c348f",
  blueDeep: "#101f52",
  blueSoft: "#eef2ff",
  blueTint: "#dbe3fb",
  yellow: "#f2c14e",
  yellowSoft: "#fdf3d8",
  ink: "#1f2937",
  muted: "#6b7590",
  border: "#dde3f2",
  danger: "#c0392b",
  success: "#1f7a4d",
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 18,
} as const;

export function formatDateTime(value: number | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("fr-FR", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDate(value: number | null | undefined): string {
  if (!value) return "Date à préciser";
  return new Date(value).toLocaleDateString("fr-FR", {
    weekday: "short",
    day: "numeric",
    month: "long",
  });
}
