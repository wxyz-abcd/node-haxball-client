// Ids, names and validation for custom themes. Ids are also file names on disk, so two themes
// must never share one: saving or importing a theme must never silently replace another.

const MAX_NAME_LENGTH = 40;

export function slugifyThemeName(name) {
  return String(name ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // á -> a
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, MAX_NAME_LENGTH);
}

// `base` if free, otherwise base_2, base_3...
export function uniqueThemeId(name, takenIds) {
  const taken = new Set(takenIds);
  const base = slugifyThemeName(name) || 'theme';
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}_${n}`)) n++;
  return `${base}_${n}`;
}

// `name` if free (case-insensitive), otherwise "name (2)", "name (3)"...
export function uniqueThemeName(name, takenNames) {
  const taken = new Set([...takenNames].map((n) => String(n).toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  const base = name.replace(/ \(\d+\)$/, '');
  let n = 2;
  while (taken.has(`${base} (${n})`.toLowerCase())) n++;
  return `${base} (${n})`;
}

// Next free default name for a new theme: "My Theme", "My Theme 2"...
export function nextDefaultThemeName(takenNames, base = 'My Theme') {
  const taken = new Set([...takenNames].map((n) => String(n).toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  let n = 2;
  while (taken.has(`${base} ${n}`.toLowerCase())) n++;
  return `${base} ${n}`;
}

// Keeps only CSS custom properties with plain string values.
export function sanitizeThemeVariables(variables) {
  if (!variables || typeof variables !== 'object' || Array.isArray(variables)) return null;
  const clean = {};
  for (const [key, value] of Object.entries(variables)) {
    if (!/^--[a-zA-Z0-9-]+$/.test(key)) continue;
    if (typeof value !== 'string' && typeof value !== 'number') continue;
    const str = String(value);
    if (str.length > 500 || /[;{}]/.test(str)) continue;
    clean[key] = str;
  }
  return Object.keys(clean).length ? clean : null;
}

export function parseThemeFile(jsonString) {
  let data;
  try {
    data = JSON.parse(jsonString);
  } catch {
    throw new Error('The file is not valid JSON');
  }
  const name = typeof data?.name === 'string' ? data.name.trim().slice(0, MAX_NAME_LENGTH) : '';
  if (!name) throw new Error('The theme has no name');
  const variables = sanitizeThemeVariables(data.variables);
  if (!variables) throw new Error('The theme has no colors');
  return { id: typeof data.id === 'string' ? data.id : null, name, variables };
}

const canonical = (variables) =>
  JSON.stringify(Object.keys(variables).sort().map((k) => [k, variables[k]]));

// A " (2)" suffix added on import doesn't make it a different theme.
const baseName = (name) => String(name).replace(/ \(\d+\)$/, '').toLowerCase();

export function sameThemeContent(a, b) {
  return baseName(a.name) === baseName(b.name) && canonical(a.variables) === canonical(b.variables);
}

// Decides how an imported theme joins the existing ones without replacing any of them.
// Returns { status: 'existing', theme } when an identical theme is already there, otherwise
// { status: 'imported', theme, renamed } with a free id (and a free name if it clashed).
export function planThemeImport(imported, existingThemes) {
  const all = Object.values(existingThemes);
  const same = all.find((t) => !t.builtIn && sameThemeContent(t, imported));
  if (same) return { status: 'existing', theme: same };
  const name = uniqueThemeName(imported.name, all.map((t) => t.name));
  const preferredId = slugifyThemeName(imported.id) || slugifyThemeName(name);
  const id = uniqueThemeId(preferredId, Object.keys(existingThemes));
  return {
    status: 'imported',
    renamed: name !== imported.name,
    theme: { id, name, builtIn: false, variables: imported.variables },
  };
}

export function themeExportFileName(theme) {
  return `${slugifyThemeName(theme.name) || theme.id || 'theme'}.json`;
}
