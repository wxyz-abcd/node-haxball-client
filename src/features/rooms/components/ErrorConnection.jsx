import { useNavigate } from "react-router-dom"
import { t, useT } from "../../../i18n/index.js";

export default function ErrorConnection({message}) {
  useT();
    const navigate = useNavigate();
    const closeError = () => {
        navigate('/RoomList');
        window.API.Callback.remove("Wheel");
    };

    return (
    <div className="disconnected-view">
        <div className="dialog basic-dialog">
            <h1>{t("Disconnected")}</h1>
            <p>{message}</p>
            <button onClick={closeError}>{t("Ok")}</button>
        </div>
    </div>
)
}