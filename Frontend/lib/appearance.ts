export type Appearance = "light" | "dark" | "system";
export const STORAGE_KEY = "motormate.appearance";
export const CHANGE_EVENT = "motormate.appearance.change";
let fallback: Appearance | undefined;
export function parseAppearance(value: string | null): Appearance {
  return value === "dark" || value === "system" ? value : "light";
}
export function readAppearance(): Appearance {
  if (typeof window === "undefined") return "light";
  if (fallback) return fallback;
  try { return parseAppearance(localStorage.getItem(STORAGE_KEY)); }
  catch { return "light"; }
}
export function resolveAppearance(value: Appearance, prefersDark: boolean): "light" | "dark" {
  return value === "dark" || (value === "system" && prefersDark) ? "dark" : "light";
}
export function applyAppearance(value: Appearance) {
  const resolved = resolveAppearance(value, window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", resolved === "dark");
  document.documentElement.style.colorScheme = resolved;
}
export function saveAppearance(value: Appearance) {
  fallback = value;
  try { localStorage.setItem(STORAGE_KEY, value); fallback = undefined; } catch { /* current tab only */ }
  applyAppearance(value);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}
export function subscribeAppearance(callback: () => void) {
  window.addEventListener(CHANGE_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => { window.removeEventListener(CHANGE_EVENT, callback); window.removeEventListener("storage", callback); };
}
// Run before paint to avoid a light-mode flash when a preference is stored.
export const APPEARANCE_BOOTSTRAP = `(function(){try{var p=localStorage.getItem('motormate.appearance');var d=p==='dark'||(p==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);document.documentElement.style.colorScheme=d?'dark':'light';}catch(e){}})();`;
