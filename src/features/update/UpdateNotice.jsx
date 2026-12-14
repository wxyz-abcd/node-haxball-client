import { useCallback, useEffect, useRef, useState } from "react";
import { manifestUrl } from "../../../package.json";
import { getAppUpdater } from "../../platform/index.js";
import { useDismissable } from "../../components/layerStack.js";
import { t, useT } from "../../i18n/index.js";
import { findAndroidUpdate } from "./appUpdate.js";

const formatMB = (bytes) => (bytes / 1048576).toFixed(1);

// Android: once per app start, offers the newer release APK if the manifest has one.
// Downloading it opens Android's installer; the desktop app updates itself before opening (main.js).
export default function UpdateNotice() {
  useT();
  const updaterRef = useRef(null);
  const [update, setUpdate] = useState(null); // { version, url, installed }
  const [phase, setPhase] = useState("offer"); // offer | permission | downloading | installing | error
  const [progress, setProgress] = useState(null); // { received, total }
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      const updater = await getAppUpdater();
      if (!updater || !manifestUrl) return;
      updaterRef.current = updater;
      const [installed, manifest] = await Promise.all([updater.getInstalledVersion(), updater.fetchManifest(manifestUrl)]);
      const found = findAndroidUpdate(manifest, installed);
      if (alive && found) setUpdate({ ...found, installed });
    })().catch((e) => console.warn("Update check failed:", e?.message ?? e));
    return () => { alive = false; };
  }, []);

  // Android's answer once the APK is handed over (see onInstallStatus).
  useEffect(() => {
    if (!update) return;
    return updaterRef.current.onInstallStatus(({ status, message }) => {
      if (status === "confirm") setPhase("installing");
      else if (status === "cancelled") setPhase("offer");
      else {
        setError(message || t("Android did not install the update."));
        setPhase("error");
      }
    });
  }, [update]);

  const close = useCallback(() => {
    if (phase === "downloading") updaterRef.current?.cancelDownload();
    setUpdate(null);
  }, [phase]);
  useDismissable(close, !!update);

  const install = useCallback(async () => {
    const updater = updaterRef.current;
    if (!(await updater.canInstall())) {
      setPhase("permission");
      return;
    }
    setPhase("downloading");
    setProgress(null);
    try {
      await updater.downloadAndInstall(update.url, (received, total) => setProgress({ received, total }));
      setPhase("installing");
    } catch (e) {
      if (e?.message === "cancelled") return;
      setError(e?.message ?? String(e));
      setPhase("error");
    }
  }, [update]);

  // Coming back from Android's settings: continue if the user allowed installing apps.
  useEffect(() => {
    if (phase !== "permission") return;
    const onVisible = async () => {
      if (document.visibilityState === "visible" && (await updaterRef.current.canInstall())) install();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [phase, install]);

  if (!update) return null;
  const percent = progress?.total > 0 ? Math.round((progress.received / progress.total) * 100) : null;

  return (
    <div className="update-notice-backdrop">
      <div className="dialog basic-dialog update-notice">
        <h1>{t("Update available")}</h1>
        <p>{t("Version {version} is available (you have {installed}).", { version: update.version, installed: update.installed })}</p>
        {phase === "permission" && (
          <p>{t("To update, allow this app to install apps in Android's settings, then come back.")}</p>
        )}
        {phase === "downloading" && (
          <>
            <progress className="update-progress" max={100} value={percent ?? undefined} />
            <p>
              {progress
                ? percent != null
                  ? t("Downloading... {done} of {total} MB", { done: formatMB(progress.received), total: formatMB(progress.total) })
                  : t("Downloading... {done} MB", { done: formatMB(progress.received) })
                : t("Downloading...")}
            </p>
          </>
        )}
        {phase === "installing" && <p>{t("Confirm the installation in the window Android opened.")}</p>}
        {phase === "error" && <p className="update-error">{t("The update failed: {error}", { error })}</p>}
        <div className="buttons">
          <button onClick={close}>{phase === "downloading" ? t("Cancel") : t("Later")}</button>
          {phase === "offer" && <button onClick={install}>{t("Update")}</button>}
          {phase === "permission" && <button onClick={() => updaterRef.current.openInstallSettings()}>{t("Open settings")}</button>}
          {(phase === "error" || phase === "installing") && <button onClick={install}>{t("Retry")}</button>}
        </div>
      </div>
    </div>
  );
}
