import { useState } from "react";
import Toggle from "../Toggle";
import playerDefaultValues from "../../hooks/PlayerDataDefaultValues"
import { t, useT } from "../../i18n/index.js";

export default function SoundContent({ player, setPlayerField }) {
  useT();
  const [playerCopy, setPlayerCopy] = useState(player);

  const changed = (field, value) => {
    setPlayerField('sound', { ...player.sound, [field]: value });
    setPlayerCopy(prev => ({ ...prev, sound: { ...prev.sound, [field]: value } }));
  };

  return (
    <div className="section selected">
        <Toggle title={t("Sounds enabled")} value={playerCopy.sound.main} defaultValue={playerDefaultValues.sound.main} onChange={(value) => changed("main", value)}/>
        <Toggle title={t("Chat sound enabled")} value={playerCopy.sound.chat} defaultValue={playerDefaultValues.sound.chat} onChange={(value) => changed("chat", value)}/>
        <Toggle title={t("Nick highlight sound enabled")} value={playerCopy.sound.highlight} defaultValue={playerDefaultValues.sound.highlight} onChange={(value) => changed("highlight", value)}/>
        <Toggle title={t("Crowd sound enabled")} value={playerCopy.sound.crowd} defaultValue={playerDefaultValues.sound.crowd} onChange={(value) => changed("crowd", value)}/>
    </div>
  );
}
