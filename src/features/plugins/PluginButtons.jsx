import { useSyncExternalStore } from "react";
import { getButtonsSnapshot, subscribeUI } from "./clientPlugins.js";

// Buttons that enabled client plugins added with app.addButton({ place, ... }).
export default function PluginButtons({ place }) {
  const buttons = useSyncExternalStore(subscribeUI, getButtonsSnapshot, getButtonsSnapshot)
    .filter((button) => button.place === place);
  return buttons.map((button) => (
    <button
      key={button.id}
      type="button"
      className="plugin-button"
      data-plugin={button.plugin}
      title={button.title || button.plugin}
      onClick={button.onClick}
    >
      {place === "roomList" ? <div>{button.label}</div> : button.label}
    </button>
  ));
}
