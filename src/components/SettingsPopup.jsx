import { useState } from "react";
import { usePlayerData } from "../hooks/usePlayerData.jsx";
import SoundContent from "./settingsTabs/SoundContent.jsx";
import VideoContent from "./settingsTabs/VideoContent.jsx";
import InputContent from "./settingsTabs/InputContent.jsx";
import MiscContent from "./settingsTabs/MiscContent.jsx";
import ThemeContent from "./settingsTabs/ThemeContent.jsx";
import PluginsContent from "./settingsTabs/PluginsContent.jsx";
import { useCallback, useEffect, useRef } from "react";
import ConfirmDialog from "./ConfirmDialog.jsx";
import { t, useT } from "../i18n/index.js";

function SettingsPopup({onClose, setCloseGuard, roomRef /*PlayerDataProvider*/}) {
  useT();
  const { player, setPlayerField } = usePlayerData();
  const setPlayerFieldCb = useCallback((field, value) => {
    setPlayerField(field, value);
  }, [setPlayerField]);

  const [activeTab, setActiveTab] = useState("sound");

  // A tab with unsaved changes (the theme editor) sets { save, discard } here.
  const unsavedRef = useRef(null);
  const setUnsavedGuard = useCallback((guard) => {
    unsavedRef.current = guard;
  }, []);
  const [pendingAction, setPendingAction] = useState(null);

  // Runs `action` (closing, switching tab) right away, or after asking about unsaved changes.
  const requestLeave = useCallback((action) => {
    if (unsavedRef.current) setPendingAction(() => action);
    else action();
  }, []);
  const requestClose = useCallback(() => requestLeave(() => onClose?.()), [requestLeave, onClose]);
  const selectTab = (tab) => {
    if (tab !== activeTab) requestLeave(() => setActiveTab(tab));
  };

  useEffect(() => {
    setCloseGuard?.(requestClose);
    return () => setCloseGuard?.(null);
  }, [setCloseGuard, requestClose]);

  const resolvePending = (choice) => {
    const action = pendingAction;
    const guard = unsavedRef.current;
    setPendingAction(null);
    if (choice === "cancel") return;
    if (choice === "save") guard?.save();
    else guard?.discard();
    unsavedRef.current = null;
    action?.();
  };

  const renderContent = () => {
    switch (activeTab) {
      case "sound": return <SoundContent player={player} setPlayerField={setPlayerFieldCb} />;
      case "video": return <VideoContent player={player} setPlayerField={setPlayerFieldCb} roomRef={roomRef} />;
      case "input": return <InputContent player={player} setPlayerField={setPlayerFieldCb} />;
      case "misc": return <MiscContent player={player} setPlayerField={setPlayerFieldCb} roomRef={roomRef} />;
      case "theme": return <ThemeContent setUnsavedGuard={setUnsavedGuard} />;
      case "plugins": return <PluginsContent player={player} setPlayerField={setPlayerFieldCb} roomRef={roomRef} />;
      default: return null;
    }
  };

  return (
    <div className="view-wrapper">
      <div className="dialog settings-view">
        <h1>{t("Settings")}</h1>
        <button onClick={requestClose} data-hook="close">{t("Close")}</button>
        <div className="tabs">
          <button 
            onClick={() => selectTab("sound")} 
            data-hook="soundbtn" 
            className={activeTab === "sound" ? "active" : ""}
          >
          {t("Sound")}
          </button>
          <button 
            onClick={() => selectTab("video")} 
            data-hook="videobtn" 
            className={activeTab === "video" ? "active" : ""}
          >
          {t("Video")}
          </button>
          <button 
            onClick={() => selectTab("input")} 
            data-hook="inputbtn" 
            className={activeTab === "input" ? "active" : ""}
          >
          {t("Input")}
          </button>
          <button 
            onClick={() => selectTab("misc")} 
            data-hook="miscbtn" 
            className={activeTab === "misc" ? "active" : ""}
          >
          {t("Misc")}
          </button>
          <button 
            onClick={() => selectTab("theme")} 
            data-hook="themebtn" 
            className={activeTab === "theme" ? "active" : ""}
          >
          {t("Theme")}
          </button>
          <button 
            onClick={() => selectTab("plugins")} 
            data-hook="pluginsbtn" 
            className={activeTab === "plugins" ? "active" : ""}
          >
          {t("Plugins")}
          </button>
        </div>
        <div className="tabcontents">
          {renderContent()}
        </div>
        {pendingAction && (
          <ConfirmDialog
            title={t("Unsaved changes")}
            message={t("Your theme has changes that were not saved. Save them?")}
            onDismiss={() => resolvePending("cancel")}
            buttons={[
              { label: t("Save"), onClick: () => resolvePending("save"), className: "confirm-primary" },
              { label: t("Discard"), onClick: () => resolvePending("discard"), className: "confirm-danger" },
              { label: t("Cancel"), onClick: () => resolvePending("cancel") },
            ]}
          />
        )}
      </div>
    </div>
  );
}

export default SettingsPopup;
