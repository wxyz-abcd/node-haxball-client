import { usePlayerData } from "../../../hooks/usePlayerData";
import { useEffect, useState } from "react";
import { t, useT } from "../../../i18n/index.js";

export default function AuthSetter() {
  useT();
  const { player, setPlayerField } = usePlayerData();
  const API = window.API;
  const [auth, authSet] = useState(null);
  const authInputChanged = (e) => {
    const value = e.target.value;
    if (value.length == 137) setPlayerField('authKey', value);
    authSet(value);
  }
  useEffect(() => {
    if (player.authKey) {
        authSet(player.authKey);
    } else {
        authSet('');
    }
  }, [player.authKey]);
    return (
    <div>
        {t("Auth:")}
        <br></br>
        <input value={auth} onChange={authInputChanged}></input>
    </div>
  );
}
