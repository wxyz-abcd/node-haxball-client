import { useEffect, useReducer, useRef, useState } from "react";
import {
  addAddonFile, canOpenAddonsFolder, getCachedAddons, loadAddons, openAddonsFolder, readAddonCode, removeAddon, subscribeAddons,
} from "../../features/plugins/addonStore.js";
import {
  FORK_URL, fetchCatalog, findFork, isValidGithubUser, openExternal, publishUrl, usualFork,
} from "../../features/plugins/pluginCatalog.js";
import PluginCatalog from "./PluginComponents/PluginCatalog.jsx";
import { createAddonInstance, getSessionFile, isAllowedIn, isPersistable, setSessionFile } from "../../features/plugins/addons.js";
import VariableEditor from "./PluginComponents/VariableEditor.jsx";
import { t, useT } from "../../i18n/index.js";

const EMPTY = { dir: null, plugins: [], libraries: [] };

function liveInstance(room, kind, name) {
  if (!room) return null;
  return (kind === "plugin" ? room.pluginsMap : room.librariesMap)?.[name] ?? null;
}

function modeLabel(metadata, API) {
  const create = isAllowedIn(metadata, API, "create");
  const join = isAllowedIn(metadata, API, "join");
  if (create && !join) return t("Host only");
  if (join && !create) return t("Join only");
  return null;
}

// Puts text in the clipboard (NW.js has its own clipboard; elsewhere the browser's).
async function copyText(text) {
  const nwClipboard = window.nw?.Clipboard?.get?.();
  if (nwClipboard) {
    nwClipboard.set(text, "text");
    return;
  }
  await navigator.clipboard.writeText(text);
}

function AddonRow({ entry, room, saved, onToggle, onVariable, onRemove, onPublish, refresh }) {
  useT();
  const API = window.API;
  const [open, setOpen] = useState(false);
  const isPlugin = entry.kind === "plugin";
  const live = liveInstance(room, entry.kind, entry.name);
  const roomMode = room ? (room.isHost ? "create" : "join") : null;
  const allowedHere = !roomMode || isAllowedIn(entry.metadata, API, roomMode);
  const enabled = live && isPlugin ? !!live.active : !!saved?.enabled;
  const { version, author, description } = entry.metadata ?? {};
  const variables = (entry.variables ?? []).filter((v) => !(isPlugin && v.name === "active"));
  const restriction = modeLabel(entry.metadata, API);

  let status = null;
  if (entry.error) status = <span className="addon-badge error" title={entry.error}>{t("Error")}</span>;
  else if (room && !allowedHere) status = <span className="addon-badge">{t("Not available here")}</span>;
  else if (room && !live) status = <span className="addon-badge" title={t("It was added after this room started")}>{t("Next room")}</span>;

  return (
    <div className={`addon-row${entry.error ? " broken" : ""}`}>
      <div className="addon-header">
        {isPlugin ? (
          <i
            className={`addon-toggle icon-${enabled ? "ok" : "cancel"}${entry.error ? " disabled" : ""}`}
            title={enabled ? t("Disable") : t("Enable")}
            onClick={() => !entry.error && onToggle(entry, !enabled)}
          />
        ) : (
          <i className="addon-toggle icon-circle disabled" />
        )}
        <div className="addon-title" onClick={() => setOpen((o) => !o)}>
          <span className="addon-name">{entry.name}</span>
          {version != null && <span className="addon-meta">v{version}</span>}
          {restriction && <span className="addon-badge">{restriction}</span>}
          {entry.client && (
            <span className="addon-badge" title={t("Also adds features to the client (room list, buttons, commands...) while it is enabled")}>
              {t("Client")}
            </span>
          )}
          {status}
        </div>
        <i className={`addon-expand icon-${open ? "up" : "down"}-dir`} onClick={() => setOpen((o) => !o)} />
      </div>
      {open && (
        <div className="addon-body">
          {onRemove && (
            <button type="button" className="addon-remove" onClick={() => onRemove(entry)}>{t("Delete")}</button>
          )}
          {onPublish && isPlugin && !entry.error && (
            <button type="button" className="addon-remove" title={t("Proposes this plugin for the plugin catalog, as a pull request on GitHub")} onClick={() => onPublish(entry)}>
              {t("Publish")}
            </button>
          )}
          {entry.error ? (
            <div className="addon-error">
              {entry.file}: {entry.error}
            </div>
          ) : (
            <>
              {author && <div className="addon-meta">{t("by {author}", { author })}</div>}
              {description && <div className="addon-description">{String(description).trim()}</div>}
              {variables.length > 0 && (
                <div className="addon-variables">
                  {variables.map((def) => (
                    <VariableEditor
                      key={def.name}
                      def={def}
                      room={room}
                      value={
                        live ? live[def.name]
                          : def.type === window.API.VariableType.File ? getSessionFile(entry.name, def.name)
                          : saved?.vars && def.name in saved.vars ? saved.vars[def.name] : def.value
                      }
                      liveFn={live && typeof live[def.name] === "function" ? live[def.name] : null}
                      onChange={(value) => onVariable(entry, def, value)}
                      onRun={() => {
                        try {
                          live[def.name]();
                        } catch (e) {
                          console.error(e);
                        }
                        refresh();
                      }}
                    />
                  ))}
                </div>
              )}
              <div className="addon-meta addon-file">{entry.file}</div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default function PluginsContent({ player, setPlayerField, roomRef: room }) {
  useT();
  const [registry, setRegistry] = useState(() => getCachedAddons() ?? EMPTY);
  const [loading, setLoading] = useState(!getCachedAddons());
  const [error, setError] = useState(null);
  const [, refresh] = useReducer((x) => x + 1, 0);
  const available = !!window.API;
  const inFolder = canOpenAddonsFolder();
  const fileInputRef = useRef(null);
  const [info, setInfo] = useState(null);
  const [showCatalog, setShowCatalog] = useState(false);
  const [catalog, setCatalog] = useState({ status: "idle", plugins: [], error: null });

  const loadCatalog = () => {
    setCatalog((c) => ({ ...c, status: "loading", error: null }));
    return fetchCatalog()
      .then((plugins) => {
        setCatalog({ status: "ready", plugins, error: null });
        return plugins;
      })
      .catch((e) => {
        setCatalog({ status: "error", plugins: [], error: e?.message ?? String(e) });
        return null;
      });
  };

  const toggleCatalog = () => {
    if (!showCatalog && catalog.status !== "ready") loadCatalog();
    setShowCatalog((s) => !s);
  };

  // The plugin waiting for the player's GitHub user, to publish it once they give it.
  const [askUser, setAskUser] = useState(null);
  const [userDraft, setUserDraft] = useState("");
  const [publishing, setPublishing] = useState(false);
  // The GitHub user the last new plugin was published as, to offer changing it.
  const [publishedAs, setPublishedAs] = useState(null);
  const githubUser = player.githubUser ?? "";

  const askGithubUser = (entry, message = null) => {
    setUserDraft(githubUser);
    setAskUser(entry);
    if (message) setError(message);
  };

  // Opens GitHub to propose the plugin as a pull request. A plugin already in the catalog is an
  // edit of its file there. A new one is a new file in the player's fork: it needs their GitHub
  // user, and the fork, which is created first. When the code does not fit in the link it is
  // copied, to paste it there.
  const onPublish = async (entry, user = githubUser) => {
    if (publishing) return;
    setError(null);
    setPublishedAs(null);
    setInfo(null);
    setAskUser(null);
    setPublishing(true);
    try {
      const code = readAddonCode(entry);
      const plugins = catalog.status === "ready" ? catalog.plugins : await fetchCatalog().catch(() => []);
      const inCatalog = plugins.some((p) => p.name === entry.name);
      let fork = null;
      let guessed = false;
      if (!inCatalog) {
        if (!isValidGithubUser(user)) return askGithubUser(entry);
        try {
          fork = await findFork(user);
        } catch (e) {
          if (e?.code === "noUser") return askGithubUser(entry, t("The GitHub user {user} does not exist.", { user }));
          if (e?.code !== "rateLimited") throw e;
          // GitHub did not say: the fork is most likely where GitHub puts it.
          fork = usualFork(user);
          guessed = true;
        }
        setPublishedAs(user);
        if (!fork) {
          openExternal(FORK_URL);
          setInfo(t("{user} has no fork of the plugin catalog yet. GitHub opened to create it: press \"Create fork\", then press Publish again here.", { user }));
          return;
        }
      }
      const { url, prefilled } = publishUrl(entry.name, code, inCatalog, fork);
      if (!prefilled) await copyText(code);
      openExternal(url);
      setInfo(
        (prefilled
          ? t("GitHub opened with {file} ready.", { file: `plugins/${entry.name}.js` })
          : t("GitHub opened and the code of {name} was copied: paste it there, replacing everything.", { name: entry.name })) +
          " " + (inCatalog
            ? t("Then use \"Propose changes\" and open the pull request. Remember to raise the version when you update a plugin.")
            : t("Then use \"Commit changes\" and, in your fork, \"Contribute\" > \"Open pull request\".")) +
          (guessed ? " " + t("If GitHub says the page does not exist, create your fork first: {url}", { url: FORK_URL }) : "")
      );
    } catch (e) {
      setError(t("Could not publish {name}: {error}", { name: entry.name, error: e?.message ?? String(e) }));
    } finally {
      setPublishing(false);
    }
  };

  const onGithubUser = (e) => {
    e.preventDefault();
    const user = userDraft.trim().replace(/^@/, "");
    if (!isValidGithubUser(user)) {
      setError(t("That is not a valid GitHub user."));
      return;
    }
    setPlayerField("githubUser", user);
    onPublish(askUser, user);
  };

  useEffect(() => subscribeAddons(setRegistry), []);
  useEffect(() => {
    if (!available) return;
    loadAddons()
      .then(setRegistry)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [available]);

  const addons = player.addons ?? { plugins: {}, libraries: {} };
  const savedFor = (entry) => addons[entry.kind === "plugin" ? "plugins" : "libraries"]?.[entry.name];
  const save = (entry, patch) => {
    const group = entry.kind === "plugin" ? "plugins" : "libraries";
    const prev = addons[group]?.[entry.name] ?? {};
    const next = { ...prev, ...patch(prev) };
    setPlayerField("addons", { ...addons, [group]: { ...addons[group], [entry.name]: next } });
  };

  const onToggle = (entry, active) => {
    save(entry, () => ({ enabled: active }));
    if (room) {
      try {
        if (room.pluginsMap?.[entry.name]) {
          room.setPluginActive(entry.name, active);
        } else if (active && room.addPlugin && isAllowedIn(entry.metadata, window.API, room.isHost ? "create" : "join")) {
          room.addPlugin(createAddonInstance(entry, window.API, { ...savedFor(entry), enabled: true }));
        }
      } catch (e) {
        console.error(`Could not change plugin ${entry.name}`, e);
      }
    }
    refresh();
  };

  const onVariable = (entry, def, value) => {
    if (isPersistable(def, window.API.VariableType)) {
      save(entry, (prev) => ({ vars: { ...prev.vars, [def.name]: value } }));
    } else if (def.type === window.API.VariableType.File) {
      setSessionFile(entry.name, def.name, value);
    }
    const live = liveInstance(room, entry.kind, entry.name);
    if (live) {
      try {
        live[def.name] = value;
      } catch (e) {
        console.error(`Could not set ${entry.name}.${def.name}`, e);
      }
    }
    refresh();
  };

  const reload = () => {
    setLoading(true);
    setError(null);
    loadAddons({ reload: true })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };

  // Without a folder (Android): files are added from a picker and deleted here.
  const onPickFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    try {
      await addAddonFile(file.name, await file.text());
    } catch (err) {
      setError(t("{file} is not a valid plugin: {error}", { file: file.name, error: err?.message ?? String(err) }));
    }
  };

  const onRemove = async (entry) => {
    if (!window.confirm(t("Delete {name}?", { name: entry.name }))) return;
    try {
      await removeAddon(entry);
    } catch (err) {
      setError(err?.message ?? String(err));
    }
  };

  if (!available) return <div className="plugins-tab">{t("Plugins are only available in the desktop app.")}</div>;

  const renderList = (entries) =>
    entries.map((entry) => (
      <AddonRow
        key={`${entry.kind}:${entry.file}`}
        entry={entry}
        room={room}
        saved={savedFor(entry)}
        onToggle={onToggle}
        onVariable={onVariable}
        onRemove={inFolder ? null : onRemove}
        onPublish={onPublish}
        refresh={refresh}
      />
    ));

  return (
    <div className="plugins-tab">
      <div className="plugins-actions">
        <button onClick={toggleCatalog}>{showCatalog ? t("Hide catalog") : t("Explore")}</button>
        {inFolder ? (
          <>
            <button onClick={openAddonsFolder}>{t("Open folder")}</button>
            <button onClick={reload} disabled={loading}>{loading ? t("Loading...") : t("Reload")}</button>
          </>
        ) : (
          <>
            <button onClick={() => fileInputRef.current?.click()}>{t("Add file")}</button>
            <input ref={fileInputRef} type="file" accept=".js,text/javascript,application/javascript" hidden onChange={onPickFile} />
          </>
        )}
      </div>
      <div className="plugins-warning">
        {inFolder
          ? t("Plugins run with full access to your computer. Only add files you trust.")
          : t("Plugins run with full access to the app. Only add files you trust.")}
        {room
          ? " " + (inFolder
            ? t("Changes apply to this room right away; reloaded files apply from the next room.")
            : t("Changes apply to this room right away; added files apply from the next room."))
          : ""}
      </div>
      {error && <div className="addon-error">{error}</div>}
      {info && <div className="addon-meta">{info}</div>}
      {askUser && (
        <form className="plugins-github-user" onSubmit={onGithubUser}>
          <span className="addon-meta">
            {t("To publish {name}, write your GitHub user: the plugin is proposed from your fork of the catalog.", { name: askUser.name })}
          </span>
          <input value={userDraft} onChange={(e) => setUserDraft(e.target.value)} placeholder={t("GitHub user")} autoFocus spellCheck={false} />
          <button type="submit">{t("Continue")}</button>
          <button type="button" onClick={() => setAskUser(null)}>{t("Cancel")}</button>
        </form>
      )}
      {publishedAs && !askUser && (
        <div className="addon-meta">
          {t("GitHub user: {user}", { user: publishedAs })}{" "}
          <button
            type="button"
            className="addon-remove"
            onClick={() => {
              setPlayerField("githubUser", "");
              setPublishedAs(null);
              setInfo(null);
            }}
          >
            {t("Change")}
          </button>
        </div>
      )}
      {showCatalog && (
        <>
          <h3>{t("Plugin catalog")}</h3>
          <PluginCatalog
            catalog={catalog}
            installed={registry.plugins}
            onRetry={loadCatalog}
            onError={setError}
            onInstalled={(entry) => setInfo(t("{name} was installed. Enable it below; it applies from the next room.", { name: entry.name }))}
          />
        </>
      )}
      <h3>{t("Plugins")}</h3>
      {registry.plugins.length
        ? renderList(registry.plugins)
        : <div className="addon-meta">{inFolder ? t("No plugins. Put .js files in the plugins folder.") : t("No plugins. Add a .js file.")}</div>}
      {registry.libraries.length > 0 && (
        <>
          <h3>{t("Libraries")}</h3>
          {renderList(registry.libraries)}
        </>
      )}
    </div>
  );
}
