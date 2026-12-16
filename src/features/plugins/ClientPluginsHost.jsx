import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { usePlayerData } from "../../hooks/usePlayerData.jsx";
import { getLanguage, subscribeLanguage } from "../../i18n/index.js";
import { getCachedAddons, loadAddons, subscribeAddons } from "./addonStore.js";
import { getSessionFile, isPersistable } from "./addons.js";
import { emit, getToastsSnapshot, setHost, setRoute, subscribeUI, syncClientPlugins } from "./clientPlugins.js";
import { loadAvatarBlob, migrateAvatarSetting } from "../avatar/avatarStore.js";

// Values of a plugin's variables: what the user saved in Settings → Plugins, or the defaults.
function variablesOf(entry, saved) {
  const VariableType = window.API?.VariableType;
  const values = {};
  for (const def of entry.variables ?? []) {
    if (VariableType && def.type === VariableType.File) {
      values[def.name] = getSessionFile(entry.name, def.name) ?? def.value;
      continue;
    }
    if (!isPersistable(def, VariableType)) continue;
    values[def.name] = saved?.vars && def.name in saved.vars ? saved.vars[def.name] : def.value;
  }
  return values;
}

// Messages of app.toast, at the top of the screen.
function PluginToasts() {
  const toasts = useSyncExternalStore(subscribeUI, getToastsSnapshot, getToastsSnapshot);
  if (!toasts.length) return null;
  return (
    <div className="plugin-toasts">
      {toasts.map((toast) => (
        <div key={toast.id} className="plugin-toast" data-plugin={toast.plugin}>
          {toast.text}
        </div>
      ))}
    </div>
  );
}

// Loads the addons folder when the app starts (desktop only), keeps the client part of every
// enabled plugin running and shows their toasts.
export default function ClientPluginsHost() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { player, setPlayerField } = usePlayerData();
  const savedRef = useRef(player.addons?.plugins);
  savedRef.current = player.addons?.plugins;
  const avatarRef = useRef(player.renderer?.playerAvatarTexturePath);
  avatarRef.current = player.renderer?.playerAvatarTexturePath;
  const playerRendererRef = useRef(player.renderer);
  playerRendererRef.current = player.renderer;
  const [registry, setRegistry] = useState(getCachedAddons);

  useEffect(() => {
    setHost({ navigate, getLanguage, getMyAvatar: () => loadAvatarBlob(avatarRef.current) });
  }, [navigate]);

  // Older versions saved the avatar picture itself in the settings (as a data: URL): move it out.
  const avatarSetting = player.renderer?.playerAvatarTexturePath;
  useEffect(() => {
    if (typeof avatarSetting !== "string" || !avatarSetting.startsWith("data:")) return;
    let cancelled = false;
    migrateAvatarSetting(avatarSetting)
      .then((ref) => {
        if (cancelled || !ref || avatarRef.current !== avatarSetting) return;
        setPlayerField("renderer", { ...playerRendererRef.current, playerAvatarTexturePath: ref });
      })
      .catch((e) => console.warn("Could not move the avatar out of the settings", e));
    return () => { cancelled = true; };
  }, [avatarSetting, setPlayerField]);

  useEffect(() => setRoute(pathname), [pathname]);

  useEffect(() => {
    const unsubscribe = subscribeAddons(setRegistry);
    loadAddons().then(setRegistry).catch((e) => console.error("Could not load addons", e));
    return unsubscribe;
  }, []);

  useEffect(() => subscribeLanguage(() => emit("languageChanged", { language: getLanguage() })), []);

  const saved = player.addons?.plugins;
  useEffect(() => {
    if (!registry) return;
    syncClientPlugins(
      registry.plugins,
      (entry) => !!saved?.[entry.name]?.enabled,
      (entry) => variablesOf(entry, savedRef.current?.[entry.name])
    );
  }, [registry, saved]);

  return <PluginToasts />;
}
