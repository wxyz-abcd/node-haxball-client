import { useNavigate } from "react-router-dom"
import { t, useT } from "../../../i18n/index.js";

export default function ConnectingState({ connInfo, cancel }) {
  useT();
    const navigate = useNavigate();
    const cancelFunc = () => {
        cancel?.();
        navigate('/RoomList');
        window.API.Callback.remove("Wheel");
    }

    return <div className={`connecting-view`}>
      <div className="dialog">
        <h1>{t("Connecting")}</h1>
        <div className={`connecting-view-log`}>
          {connInfo?.split(',').map((info, index) =>
            <p key={index}>{t(info)}</p>
          )}
        </div>
        <button onClick={cancelFunc}>{t("Cancel")}</button>
      </div>
    </div>
}