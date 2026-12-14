import { useNavigate } from "react-router-dom";
import { t, useT } from "../../../../i18n/index.js";

function LeaveRoomPopup({room, showPopup}) {
  useT();
    const navigate = useNavigate();
    const handleLeave = () => {
        navigate('/RoomList')
    }

    return (
        <div className="dialog basic-dialog leave-room-view">
            <h1>{t("Leave room?")}</h1>
            <p>{t("Are you sure you want to leave the room?")}</p>
            <div className="buttons">
                <button onClick={()=>showPopup(null)}>{t("Cancel")}</button>
                <button onClick={handleLeave}><i className="icon-logout"></i>{t("Leave")}</button>
            </div>
        </div>
    )
}

export default LeaveRoomPopup