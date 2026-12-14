import { useState } from "react"
import { t, useT } from "../../../../i18n/index.js";

function KickBanPopup({ clickedPlayer, showPopup, room }) {
  useT();
    const [ban, setBan] = useState(false)
    const [reason, setReason] = useState(null)
    const handleKickButton = () => {
        room.kickPlayer(clickedPlayer.id, reason, ban)
        showPopup(null)
    }
    return (
        <div className="dialog">
            <h1>Kick {clickedPlayer.name}</h1>
            <div className="label-input">
                <label>{t("Reason:")} </label>
                <input onChange={(e) => setReason(e.target.value)} value={reason} type="text" data-hook="reason" maxLength={100}></input>
            </div>
            <button onClick={()=>setBan(!ban)} data-hook="ban-btn">
                <i className="icon-block">
                    Ban from rejoining:
                </i>
                <span>{ban ? ' Yes' : ' No'}</span>
            </button>
            <div className="row">
                <button onClick={()=>showPopup(null)}>{t("Cancel")}</button>
                <button onClick={handleKickButton}>{t("Kick")}</button>
            </div>
        </div>
    )
}

export default KickBanPopup