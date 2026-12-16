import React, { useEffect, useState } from "react";
import { t, useT } from "../../../i18n/index.js";
import { resolveAvatarUrl } from "../../../features/avatar/avatarStore.js";

// Picks the avatar drawn on your disc: a picture or an animated GIF.
// `selected` is the saved avatar (a reference from avatarStore); onSelect(file) gets the picked
// File, or null to clear. It returns a promise; a rejection with a `code` is shown to the player.
export default function AvatarSelector({ onSelect, selected }) {
  useT();
  const [previewUrl, setPreviewUrl] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    resolveAvatarUrl(selected).then((url) => { if (!cancelled) setPreviewUrl(url); });
    return () => { cancelled = true; };
  }, [selected]);

  const choose = async (file) => {
    setError(null);
    setBusy(true);
    try {
      await onSelect?.(file);
    } catch (e) {
      console.error("Could not set the avatar", e);
      setError(
        e?.code === "tooBig" ? t("The file is too big (10 MB max).")
          : e?.code === "notImage" ? t("That file is not a picture or a GIF.")
          : t("Could not save the avatar.")
      );
    } finally {
      setBusy(false);
    }
  };

  const handleFileChange = (event) => {
    const file = event.target.files[0];
    event.target.value = ""; // picking the same file again still fires change
    if (file) choose(file);
  };

  return (
    <div className="label-input" style={{ flexDirection: "column", gap: "8px", padding: "8px" }}>
      <label style={{ fontWeight: "bold" }}>{t("Avatar")}</label>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "50px" }}>
        {previewUrl ? (
          <img
            src={previewUrl}
            alt="Current Avatar"
            style={{
              width: "50px",
              height: "50px",
              borderRadius: "50%",
              objectFit: "cover",
              border: "1px solid var(--border-accent)",
            }}
          />
        ) : (
          <span style={{ color: "var(--text-secondary)", fontSize: "12px" }}>{t("No avatar selected")}</span>
        )}
      </div>

      <span style={{ color: "var(--text-secondary)", fontSize: "12px", textAlign: "center" }}>
        {t("A picture or an animated GIF (10 MB max).")}
      </span>
      {error && <span style={{ color: "var(--btn-danger)", fontSize: "12px", textAlign: "center" }}>{error}</span>}

      <div className="row" style={{ width: "100%", gap: "6px" }}>
        <div className="file-btn" style={{ flex: 1 }}>
          <label htmlFor="avatar-file-input">
            {previewUrl ? t("Change image") : t("Select image")}
          </label>
          <input
            id="avatar-file-input"
            type="file"
            accept="image/gif,image/png,image/jpeg,image/webp"
            disabled={busy}
            onChange={handleFileChange}
          />
        </div>

        {previewUrl && (
          <button
            type="button"
            disabled={busy}
            onClick={() => choose(null)}
            style={{ backgroundColor: "var(--btn-danger)", flex: "0 0 auto" }}
          >
            {t("Clear")}
          </button>
        )}
      </div>
    </div>
  );
}
