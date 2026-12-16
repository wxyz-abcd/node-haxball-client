import { useState } from "react";
import { installAddon } from "../../../features/plugins/addonStore.js";
import { CLIENT_API_VERSION } from "../../../features/plugins/clientPlugins.js";
import { catalogSourceUrl, catalogStatus, downloadCatalogPlugin, openExternal } from "../../../features/plugins/pluginCatalog.js";
import { t, useT } from "../../../i18n/index.js";

const USE_LABELS = {
  internet: () => t("Uses the internet"),
  files: () => t("Reads and writes files"),
  programs: () => t("Runs programs on your computer"),
  system: () => t("Uses system features"),
  modules: () => t("Loads other modules"),
};

function CatalogRow({ entry, installed, onInstalled, onError }) {
  useT();
  const [busy, setBusy] = useState(false);
  const { status, local } = catalogStatus(entry, installed);
  const tooNew = entry.minClientApi != null && entry.minClientApi > CLIENT_API_VERSION;

  const install = async () => {
    const warning = entry.uses.length
      ? t("{name} can: {uses}.", { name: entry.name, uses: entry.uses.map((u) => USE_LABELS[u]().toLowerCase()).join(", ") }) + "\n\n"
      : "";
    const question = status === "update"
      ? t("Update {name} to version {version}?", { name: entry.name, version: entry.version })
      : t("Install {name}?", { name: entry.name });
    if (!window.confirm(`${question}\n\n${warning}${t("Plugins run with full access to your computer. Only add files you trust.")}`)) return;
    setBusy(true);
    onError(null);
    try {
      const code = await downloadCatalogPlugin(entry);
      await installAddon(entry.file, code, local);
      onInstalled(entry);
    } catch (e) {
      console.error(`Could not install ${entry.name}`, e);
      onError(e?.code === "hashMismatch"
        ? t("{name} was not installed: the downloaded file is not the published one.", { name: entry.name })
        : t("{name} could not be installed: {error}", { name: entry.name, error: e?.message ?? String(e) }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="addon-row">
      <div className="addon-header">
        <div className="addon-title">
          <span className="addon-name">{entry.name}</span>
          {entry.version && <span className="addon-meta">v{entry.version}</span>}
          {entry.client && <span className="addon-badge">{t("Client")}</span>}
          {status === "installed" && <span className="addon-badge">{t("Installed")}</span>}
        </div>
        {status !== "installed" && (
          <button type="button" disabled={busy || tooNew} onClick={install}>
            {busy ? t("Installing...") : status === "update" ? t("Update") : t("Install")}
          </button>
        )}
      </div>
      <div className="addon-body">
        {entry.author && <div className="addon-meta">{t("by {author}", { author: entry.author })}</div>}
        {entry.description && <div className="addon-description">{entry.description}</div>}
        {entry.uses.length > 0 && (
          <div className="addon-meta addon-uses">
            {entry.uses.map((u) => <span key={u} className="addon-badge">{USE_LABELS[u]()}</span>)}
          </div>
        )}
        {tooNew && <div className="addon-error">{t("It needs a newer version of the client.")}</div>}
        <div className="addon-meta">
          <a href={catalogSourceUrl(entry)} onClick={(e) => { e.preventDefault(); openExternal(catalogSourceUrl(entry)); }}>
            {t("View code")}
          </a>
        </div>
      </div>
    </div>
  );
}

// The plugins of the catalog (pluginCatalog.js), to install or update. `catalog` is
// { status: "loading" | "ready" | "error", plugins, error }.
export default function PluginCatalog({ catalog, installed, onRetry, onInstalled, onError }) {
  useT();
  if (catalog.status === "loading") return <div className="addon-meta">{t("Loading...")}</div>;
  if (catalog.status === "error") {
    return (
      <div className="addon-error">
        {t("Could not load the plugin catalog: {error}", { error: catalog.error })}{" "}
        <button type="button" onClick={onRetry}>{t("Retry")}</button>
      </div>
    );
  }
  if (!catalog.plugins.length) return <div className="addon-meta">{t("The catalog has no plugins yet.")}</div>;
  return catalog.plugins.map((entry) => (
    <CatalogRow key={entry.name} entry={entry} installed={installed} onInstalled={onInstalled} onError={onError} />
  ));
}
