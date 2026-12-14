import { useState, useCallback, useRef, useEffect } from 'react';
import { useTheme } from '../../themes/ThemeContext.jsx';
import {
  VARIABLE_GROUPS,
  DERIVED_VAR_CONFIG,
  expandThemeVariables,
  parseColor,
  composeColor,
} from '../../themes/themeUtils.js';
import { usePlayerData } from '../../hooks/usePlayerData.jsx';
import { nextDefaultThemeName, themeExportFileName } from '../../themes/themeIds.js';
import { t, useT } from "../../i18n/index.js";

function ColorAlphaControl({ value, onChange }) {
  const parsed = parseColor(value) || { r: 0, g: 0, b: 0, a: 1 };
  const hex6 = '#' + [parsed.r, parsed.g, parsed.b].map(c => {
    const h = Math.max(0, Math.min(255, c)).toString(16);
    return h.length === 1 ? '0' + h : h;
  }).join('');
  const alphaPct = Math.round(parsed.a * 100);

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <span style={{ fontSize: 11, opacity: 0.6, fontFamily: 'monospace', minWidth: 90, textAlign: 'right' }}>
        {value}
      </span>
      <input
        type="color"
        value={hex6}
        onChange={e => onChange(composeColor(e.target.value, parsed.a))}
        style={{ width: 28, height: 22, border: 'none', padding: 0, background: 'none', cursor: 'pointer' }}
      />
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={alphaPct}
        title={`Opacity: ${alphaPct}%`}
        onChange={e => onChange(composeColor(hex6, Number(e.target.value) / 100))}
        style={{ width: 60, cursor: 'pointer' }}
      />
      <span style={{ fontSize: 10, opacity: 0.55, minWidth: 28 }}>{alphaPct}%</span>
    </div>
  );
}

function RangeControl({ value, min, max, step, unit, onChange }) {
  const numeric = parseFloat(value) || 0;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={numeric}
        onChange={e => onChange(`${e.target.value}${unit}`)}
        style={{ width: 90, cursor: 'pointer' }}
      />
      <span style={{ fontSize: 11, opacity: 0.6, fontFamily: 'monospace', minWidth: 32 }}>
        {numeric}{unit}
      </span>
    </div>
  );
}

function computeInitialCustomDerived(vars) {
  const set = new Set();
  Object.values(DERIVED_VAR_CONFIG).forEach(derivedList => {
    derivedList.forEach(d => {
      if (vars[d.key] !== undefined) set.add(d.key);
    });
  });
  return set;
}

/**
 * Theme settings tab. Contains:
 * - Theme selector dropdown
 * - Edit / Delete buttons for custom themes
 * - Theme creator/editor with color pickers
 * - Import / Export functionality
 */
export default function ThemeContent({ setUnsavedGuard }) {
  useT();
  const {
    activeThemeId,
    switchTheme,
    previewTheme,
    cancelPreview,
    saveCustomTheme,
    deleteCustomTheme,
    exportTheme,
    importTheme,
    getThemeList,
    getTheme,
  } = useTheme();
  const { setPlayerField } = usePlayerData();

  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editVars, setEditVars] = useState({});
  const [editId, setEditId] = useState(null); // null for new, string for editing existing
  const [customDerived, setCustomDerived] = useState(new Set());
  const [importMessage, setImportMessage] = useState(null); // { error: bool, text }
  const [initialEdit, setInitialEdit] = useState(null); // { name, vars } when the editor opened
  const fileInputRef = useRef(null);
  const editingRef = useRef(false);

  const startEditing = useCallback((name, vars, id) => {
    setEditName(name);
    setEditVars({ ...vars });
    setEditId(id);
    setCustomDerived(computeInitialCustomDerived(vars));
    setInitialEdit({ name, vars: JSON.stringify(vars) });
    setEditing(true);
  }, []);

  const themes = getThemeList();

  // ── Theme switching ──
  const handleThemeChange = useCallback((e) => {
    const id = e.target.value;
    switchTheme(id);
    setPlayerField('theme', id);
  }, [switchTheme, setPlayerField]);

  // ── Create new theme ──
  const handleCreateNew = useCallback(() => {
    const current = getTheme(activeThemeId);
    if (current) startEditing(nextDefaultThemeName(getThemeList().map(t => t.name)), current.variables, null);
  }, [getTheme, getThemeList, activeThemeId, startEditing]);

  // ── Edit existing custom theme ──
  const handleEdit = useCallback(() => {
    const theme = getTheme(activeThemeId);
    if (theme && !theme.builtIn) startEditing(theme.name, theme.variables, theme.id);
  }, [getTheme, activeThemeId, startEditing]);

  // ── Delete custom theme ──
  const handleDelete = useCallback(() => {
    if (window.confirm(t("Delete this theme?"))) {
      deleteCustomTheme(activeThemeId);
      setPlayerField('theme', 'classic');
    }
  }, [deleteCustomTheme, activeThemeId, setPlayerField]);

  // ── Color picker change (live preview) ──
  const handleColorChange = useCallback((varKey, value) => {
    setEditVars(prev => {
      const updated = { ...prev, [varKey]: value };
      const expanded = expandThemeVariables(updated);
      previewTheme(expanded);
      return updated;
    });
  }, [previewTheme]);

  const handleToggleDerived = useCallback((baseKey, derivedList) => {
    const turningOn = !derivedList.every(d => customDerived.has(d.key));

    setCustomDerived(prev => {
      const next = new Set(prev);
      derivedList.forEach(d => (turningOn ? next.add(d.key) : next.delete(d.key)));
      return next;
    });

    setEditVars(prev => {
      const updated = { ...prev };
      if (turningOn) {
        const baseVal = updated[baseKey];
        derivedList.forEach(d => {
          if (updated[d.key] === undefined && baseVal) {
            updated[d.key] = d.compute(baseVal);
          }
        });
      } else {
        derivedList.forEach(d => {
          delete updated[d.key];
        });
      }
      previewTheme(expandThemeVariables(updated));
      return updated;
    });
  }, [previewTheme, customDerived]);

  // ── Background image toggle ──
  const handleBgImageToggle = useCallback(() => {
    setEditVars(prev => {
      const current = prev['--bg-body-image'] || 'none';
      const updated = {
        ...prev,
        '--bg-body-image': 'none',
      };
      previewTheme(expandThemeVariables(updated));
      return updated;
    });
  }, [previewTheme]);

  // ── Save edited theme ──
  const handleSave = useCallback(() => {
    const name = editName.trim() || t("My Theme");
    const theme = saveCustomTheme({ id: editId, name, variables: editVars });
    switchTheme(theme.id);
    setPlayerField('theme', theme.id);
    editingRef.current = false; // the popup may unmount right after saving: don't revert the preview
    setEditing(false);
  }, [editId, editName, editVars, saveCustomTheme, switchTheme, setPlayerField]);

  // ── Cancel editing ──
  const handleCancel = useCallback(() => {
    cancelPreview();
    editingRef.current = false;
    setEditing(false);
  }, [cancelPreview]);

  // A new theme always counts as unsaved; an edited one only once something changed.
  const dirty = editing && (
    editId === null ||
    editName !== initialEdit?.name ||
    JSON.stringify(editVars) !== initialEdit?.vars
  );

  // Let the settings popup ask before closing or switching tabs with unsaved changes.
  const saveRef = useRef(handleSave);
  const cancelRef = useRef(handleCancel);
  useEffect(() => {
    saveRef.current = handleSave;
    cancelRef.current = handleCancel;
  });
  useEffect(() => {
    setUnsavedGuard?.(dirty ? { save: () => saveRef.current(), discard: () => cancelRef.current() } : null);
  }, [dirty, setUnsavedGuard]);
  useEffect(() => () => setUnsavedGuard?.(null), [setUnsavedGuard]);

  // Leaving the tab while editing must not leave the preview applied.
  useEffect(() => {
    editingRef.current = editing;
  }, [editing]);
  useEffect(() => () => {
    if (editingRef.current) cancelRef.current();
  }, []);

  // ── Export ──
  const handleExport = useCallback(() => {
    const json = exportTheme(activeThemeId);
    if (!json) return;
    try {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = themeExportFileName(getTheme(activeThemeId));
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      // Fallback: copy to clipboard
      navigator.clipboard?.writeText(json);
    }
  }, [exportTheme, getTheme, activeThemeId]);

  // ── Import ──
  const handleImportClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleImportFile = useCallback((e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportMessage(null);
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const { status, theme, renamed } = importTheme(ev.target.result);
        switchTheme(theme.id);
        setPlayerField('theme', theme.id);
        setImportMessage({
          error: false,
          text: status === 'existing'
            ? t("You already had \"{name}\", it is now selected.", { name: theme.name })
            : renamed
              ? t("Imported as \"{name}\" (that name was taken).", { name: theme.name })
              : t("Imported \"{name}\".", { name: theme.name }),
        });
      } catch (err) {
        setImportMessage({ error: true, text: t("Invalid theme file: {error}", { error: err.message }) });
      }
    };
    reader.readAsText(file);
    e.target.value = ''; // reset so same file can be re-imported
  }, [importTheme, switchTheme, setPlayerField]);

  const currentTheme = getTheme(activeThemeId);
  const isCustom = currentTheme && !currentTheme.builtIn;

  // ── Render ──
  if (editing) {
    return (
      <div className="section selected theme-editor" style={{ gap: 4 }}>
        {/* Theme name */}
        <div className="option-row" style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
          <span style={{ marginRight: 10, whiteSpace: 'nowrap' }}>{t("Theme name:")}</span>
          <input
            type="text"
            value={editName}
            onChange={e => setEditName(e.target.value)}
            style={{ flex: 1, height: 26, padding: '0 8px' }}
          />
        </div>

        {/* Background image toggle */}
        <div
          className="toggle"
          onClick={handleBgImageToggle}
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }}
        >
          <div>
            <i className={`icon-${editVars['--bg-body-image'] !== 'none' ? 'ok' : 'cancel'}`} />
            {t("Show background image")}
          </div>
        </div>

        {/* Color pickers grouped by category */}
        <div style={{ marginTop: 4, paddingRight: 4 }}>
          {VARIABLE_GROUPS.map(group => (
            <div key={group.label} style={{ marginBottom: 10 }}>
              <div style={{
                fontWeight: 'bold',
                fontSize: 12,
                textTransform: 'uppercase',
                letterSpacing: 1,
                marginBottom: 4,
                opacity: 0.6,
              }}>
                {t(group.label)}
              </div>
              {group.vars.map(v => {
                const currentVal = editVars[v.key] || '';
                const isRange = v.type === 'range';
                const isColor = !isRange && !!parseColor(currentVal);
                const derivedList = DERIVED_VAR_CONFIG[v.key];
                const isCustomizing = derivedList && derivedList.every(d => customDerived.has(d.key));
                return (
                  <div key={v.key} style={{ marginBottom: 3 }}>
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '2px 4px',
                      borderRadius: 3,
                    }}>
                      <span style={{ fontSize: 13, flex: 1 }}>{t(v.label)}</span>
                      {isRange ? (
                        <RangeControl
                          value={currentVal || `0${v.unit}`}
                          min={v.min}
                          max={v.max}
                          step={v.step}
                          unit={v.unit}
                          onChange={val => handleColorChange(v.key, val)}
                        />
                      ) : isColor ? (
                        <ColorAlphaControl
                          value={currentVal}
                          onChange={val => handleColorChange(v.key, val)}
                        />
                      ) : (
                        <input
                          type="text"
                          value={currentVal}
                          onChange={e => handleColorChange(v.key, e.target.value)}
                          style={{ width: 120, height: 22, padding: '0 6px', fontSize: 12 }}
                        />
                      )}
                    </div>

                    {/* Manual override toggle for auto-derived hover/active/etc. */}
                    {derivedList && (
                      <div style={{ marginLeft: 10, marginTop: 1, marginBottom: 2 }}>
                        <label style={{
                          fontSize: 11,
                          opacity: 0.65,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 4,
                          cursor: 'pointer',
                          userSelect: 'none',
                        }}>
                          <input
                            type="checkbox"
                            checked={isCustomizing}
                            onChange={() => handleToggleDerived(v.key, derivedList)}
                            style={{ width: 12, height: 12 }}
                          />
                          {t("Customize {names}", { names: derivedList.map(d => t(d.label)).join(' / ') })}
                        </label>

                        {isCustomizing && (
                          <div style={{ marginTop: 3, marginLeft: 2 }}>
                            {derivedList.map(d => {
                              const dVal = editVars[d.key] || '#000000';
                              return (
                                <div key={d.key} style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  marginBottom: 3,
                                }}>
                                  <span style={{ fontSize: 12, opacity: 0.75 }}>{t(d.label)}</span>
                                  <ColorAlphaControl
                                    value={dVal}
                                    onChange={val => handleColorChange(d.key, val)}
                                  />
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        {/* Save / Cancel: sticky at the bottom of the tab so they are always visible */}
        <div className="theme-editor-actions">
          {dirty && <span className="theme-editor-unsaved">{t("Unsaved changes")}</span>}
          <button onClick={handleSave} className="confirm-primary">{t("Save")}</button>
          <button onClick={handleCancel}>{t("Cancel")}</button>
        </div>
      </div>
    );
  }

  // ── Main view (not editing) ──
  return (
    <div className="section selected" style={{ gap: 6 }}>
      {/* Theme selector */}
      <div className="option-row" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span>{t("Theme")}</span>
        <select
          value={activeThemeId}
          onChange={handleThemeChange}
          style={{
            background: '#1a1a1a',
            color: '#fff',
            border: '1px solid #444',
            borderRadius: '4px',
            padding: '2px 5px',
            fontSize: '13px',
            cursor: 'pointer',
            marginLeft: 10,
          }}
        >
          {themes.map(t => (
            <option key={t.id} value={t.id}>
              {t.name}{t.builtIn ? '' : ' ★'}
            </option>
          ))}
        </select>
      </div>

      {/* Action buttons */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button onClick={handleCreateNew} style={{ flex: 1 }}>
          {t("Create New")}
        </button>
        {isCustom && (
          <>
            <button onClick={handleEdit} style={{ flex: 1 }}>
              {t("Edit")}
            </button>
            <button onClick={handleDelete} style={{ flex: 1 }}>
              {t("Delete")}
            </button>
          </>
        )}
      </div>

      {/* Import / Export */}
      <div style={{ display: 'flex', gap: 6 }}>
        <button onClick={handleExport} style={{ flex: 1 }}>
          {t("Export")}
        </button>
        <button onClick={handleImportClick} style={{ flex: 1 }}>
          {t("Import")}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json"
          onChange={handleImportFile}
          style={{ display: 'none' }}
        />
      </div>

      {importMessage && (
        <p style={{ color: importMessage.error ? '#e56e56' : 'var(--text-secondary)', fontSize: 12, marginTop: 4 }}>{importMessage.text}</p>
      )}
    </div>
  );
}
