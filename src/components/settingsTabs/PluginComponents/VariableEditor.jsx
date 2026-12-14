import { useEffect, useState } from "react";
import { t } from "../../../i18n/index.js";
import { useDismissable } from "../../layerStack.js";
import countries from "../MiscComponents/countries.json";
import { keyLabel, normalizeKeys } from "../../../features/plugins/keyNames.js";
// Editor for one addon variable (see node-haxball's VariableType). Text and number inputs
// commit on blur or Enter so half-typed values never reach the plugin.

const colorToHex = (value) => `#${((value ?? 0) & 0xffffff).toString(16).padStart(6, "0")}`;
const hexToColor = (hex) => parseInt(hex.slice(1), 16);

function clamp(value, range) {
  if (!range) return value;
  if (range.min != null && value < range.min) return range.min;
  if (range.max != null && value > range.max) return range.max;
  return value;
}

function commitOnEnter(e) {
  if (e.key === "Enter") e.currentTarget.blur();
  e.stopPropagation(); // keep game keys from firing while typing
}

function NumberField({ value, range, integer, onChange, width = 80 }) {
  return (
    <input
      key={String(value)}
      className="addon-input"
      type="number"
      style={{ width }}
      defaultValue={value ?? ""}
      min={range?.min}
      max={range?.max}
      step={range?.step ?? (integer ? 1 : "any")}
      onKeyDown={commitOnEnter}
      onBlur={(e) => {
        const parsed = integer ? parseInt(e.target.value, 10) : parseFloat(e.target.value);
        if (Number.isNaN(parsed)) {
          e.target.value = value ?? "";
          return;
        }
        const next = clamp(parsed, range);
        e.target.value = next;
        if (next !== value) onChange(next);
      }}
    />
  );
}

// options: [[value, label], ...]; values can be numbers, strings, booleans or null.
function Select({ value, options, onChange }) {
  const index = options.findIndex(([v]) => v === value);
  return (
    <select className="addon-input" value={index} onChange={(e) => onChange(options[Number(e.target.value)][0])}>
      {index < 0 && <option value={-1}>{value == null ? "-" : String(value)}</option>}
      {options.map(([, label], i) => (
        <option key={i} value={i}>
          {label}
        </option>
      ))}
    </select>
  );
}

// VariableType.Keys: a list of KeyboardEvent.code values, picked by pressing the keys.
function KeysField({ value, onChange }) {
  const keys = normalizeKeys(value);
  const [capturing, setCapturing] = useState(false);
  // Escape cancels the capture only (it is the topmost layer), not the settings popup.
  useDismissable(() => setCapturing(false), capturing);
  useEffect(() => {
    if (!capturing) return;
    const onKey = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation(); // nor the game nor the page get this key
      if (e.repeat) return;
      setCapturing(false);
      if (!keys.includes(e.code)) onChange([...keys, e.code]);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [capturing, keys, onChange]);
  return (
    <span className="addon-inline addon-keys">
      {keys.map((code) => (
        <span key={code} className="addon-key" title={code}>
          {keyLabel(code)}
          <a onClick={() => onChange(keys.filter((k) => k !== code))} title={t("Remove")}>×</a>
        </span>
      ))}
      <button
        className={`addon-run${capturing ? " capturing" : ""}`}
        onClick={() => setCapturing((c) => !c)}
        onBlur={() => setCapturing(false)}
      >
        {capturing ? t("Press a key...") : t("Add key")}
      </button>
    </span>
  );
}

// VariableType.CollisionFlags: a bit mask; one checkbox per flag of node-haxball's CollisionFlags.
function CollisionFlagsField({ value, onChange }) {
  const flags = Object.entries(window.API.CollisionFlags ?? {}).filter(([, bit]) => typeof bit === "number");
  const mask = value ?? 0;
  const on = flags.filter(([, bit]) => (mask & bit) !== 0).map(([name]) => name);
  return (
    <details className="addon-flags">
      <summary title={String(mask)}>{on.length ? on.join(", ") : t("None")}</summary>
      <div className="addon-flags-grid">
        {flags.map(([name, bit]) => (
          <label key={name}>
            <input type="checkbox" checked={(mask & bit) !== 0} onChange={(e) => onChange(e.target.checked ? mask | bit : mask & ~bit)} />
            {name}
          </label>
        ))}
      </div>
    </details>
  );
}

// VariableType.File: a browser File, as plugins read it with FileReader. Not saved between sessions.
function FileField({ value, onChange }) {
  return (
    <span className="addon-inline">
      {value?.name && <span className="addon-meta" title={value.name}>{value.name}</span>}
      <label className="addon-run addon-file-pick">
        {t("Choose file")}
        <input type="file" hidden onChange={(e) => e.target.files?.[0] && onChange(e.target.files[0])} />
      </label>
    </span>
  );
}

const FLAG_OPTIONS = [["", "-"], ...countries.map((c) => [c.abbr, c.name])];

function Field({ def, value, room, onChange, onRun, canRun }) {
  const T = window.API.VariableType;
  const { type, range } = def;
  switch (type) {
    case T.Void:
      return (
        <button className="addon-run" disabled={!canRun} title={canRun ? "" : t("Only available inside a room with this plugin")} onClick={onRun}>
          {t("Run")}
        </button>
      );
    case T.Boolean:
      return <i className={`addon-toggle icon-${value ? "ok" : "cancel"}`} onClick={() => onChange(!value)} />;
    case T.Integer:
      return <NumberField value={value} range={range} integer onChange={onChange} />;
    case T.CollisionFlags:
      return <CollisionFlagsField value={value} onChange={onChange} />;
    case T.File:
      return <FileField value={value} onChange={onChange} />;
    case T.Number:
      return <NumberField value={value} range={range} onChange={onChange} />;
    case T.BgType:
      return <Select value={value} options={[[0, t("None")], [1, t("Grass")], [2, t("Hockey")]]} onChange={onChange} />;
    case T.CameraFollow:
      return <Select value={value} options={[[0, t("None")], [1, t("Player")]]} onChange={onChange} />;
    case T.KickOffReset:
      return <Select value={value} options={[[true, t("Full")], [false, t("Partial")]]} onChange={onChange} />;
    case T.PlayerPositionInGame:
      return <Select value={value} options={Object.entries(window.API.PlayerPositionInGame ?? {}).map(([name, v]) => [v, name])} onChange={onChange} />;
    case T.Flag:
      return <Select value={value ?? ""} options={FLAG_OPTIONS} onChange={onChange} />;
    case T.Keys:
      return <KeysField value={value} onChange={onChange} />;
    case T.Progress:
      // Shown by the plugin (e.g. a download); not editable.
      return value == null
        ? <span className="addon-meta">-</span>
        : <progress className="addon-progress" max={100} value={value} title={`${value}%`} />;
    case T.String:
      return (
        <input
          key={String(value)}
          className="addon-input"
          type="text"
          defaultValue={value ?? ""}
          maxLength={range?.max}
          onKeyDown={commitOnEnter}
          onBlur={(e) => e.target.value !== (value ?? "") && onChange(e.target.value)}
        />
      );
    case T.Color: {
      const transparent = value == null || value < 0;
      return (
        <span className="addon-inline">
          <input type="color" value={colorToHex(transparent ? 0xffffff : value)} disabled={transparent} onChange={(e) => onChange(hexToColor(e.target.value))} />
          <label title={t("Transparent (-1)")}>
            <input type="checkbox" checked={transparent} onChange={(e) => onChange(e.target.checked ? -1 : 0xffffff)} /> none
          </label>
        </span>
      );
    }
    case T.Team:
      return <Select value={value} options={[[1, t("Red")], [2, t("Blue")]]} onChange={onChange} />;
    case T.TeamWithSpec:
      return <Select value={value} options={[[0, t("Spectators")], [1, t("Red")], [2, t("Blue")]]} onChange={onChange} />;
    case T.PlayerId:
      if (room?.players) {
        const options = [[null, "-"], ...room.players.map((p) => [p.id, `${p.name} (#${p.id})`])];
        return <Select value={value} options={options} onChange={onChange} />;
      }
      return <NumberField value={value} integer onChange={onChange} />;
    case T.Coordinate: {
      const [x, y] = Array.isArray(value) ? value : [0, 0];
      return (
        <span className="addon-inline">
          <NumberField value={x} width={60} onChange={(nx) => onChange([nx, y])} />
          <NumberField value={y} width={60} onChange={(ny) => onChange([x, ny])} />
        </span>
      );
    }
    default:
      return <span className="addon-meta" title={t("This type can't be edited here")}>{typeof value === "function" ? "function" : JSON.stringify(value)}</span>;
  }
}

export default function VariableEditor({ def, value, room, onChange, onRun, liveFn }) {
  const isVoid = def.type === window.API.VariableType.Void;
  const showReset = !isVoid && typeof def.value !== "function" && JSON.stringify(value) !== JSON.stringify(def.value);
  return (
    <div className="addon-variable" title={def.description || ""}>
      <span className="addon-variable-name">{def.name}</span>
      <span className="addon-variable-field">
        <Field def={def} value={value} room={room} onChange={onChange} onRun={onRun} canRun={!!liveFn} />
        {showReset && (
          <a className="addon-reset" onClick={() => onChange(Array.isArray(def.value) ? [...def.value] : def.value)}>
            {t("Reset")}
          </a>
        )}
      </span>
    </div>
  );
}
