import KickBanPopup from "./KickBanPopup"
import { t, useT } from "../../../../i18n/index.js";

function AdminPopup({ player, clickedPlayer, showPopup, room }) {
  useT();
    const handleKickClick = () => {
    showPopup({
        component: KickBanPopup,
        props: {
            clickedPlayer,
            room,
            showPopup
        }
    });
};

    const handleAdmin = () => {
        room.setPlayerAdmin(clickedPlayer.id, !clickedPlayer.isAdmin)
    }

    return (
        <div className="dialog">
            <h1>{clickedPlayer.name}</h1>
            <button onClick={handleAdmin} disabled={!player.isAdmin}>{clickedPlayer.isAdmin ? t("Remove admin") : t("Give admin")}</button>
            <button onClick={handleKickClick} disabled={!player.isAdmin}>{t("Kick")}</button>
            <button onClick={()=>showPopup(null)}>{t("Close")}</button>
        </div>
    )
}

export default AdminPopup