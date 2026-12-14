import React, { useState } from "react";
import { usePlayerData } from "../../hooks/usePlayerData.jsx";
import Game from "../game/Game.jsx";
import useRoomCreate from "../../hooks/useRoomCreate.jsx";
import Recaptcha from "./Recaptcha.jsx";
import Popup from "../../components/Popup.jsx";
import { isAndroid, solveCaptcha } from "../../platform/index.js";
import { t, useT } from "../../i18n/index.js";

export default function CreateRoom() {
  useT();
  const { player, setPlayerField } = usePlayerData();
  const [name, setName] = useState(`${player.name}'s room`);
  const [password, setPassword] = useState("");
  const [maxPl, setMaxPl] = useState(10);
  const [showInRoomList, setShowInRoomList] = useState(true);
  const [token, setToken] = useState("");

  const { roomRef, loading, error, createRoom } = useRoomCreate();
  const [roomCreated, setRoomCreated] = useState(false);
  const [popup, setPopup] = useState(null);
  const handleCreate = async (tokenToUse = token, { skipCaptcha = false } = {}) => {
    // Without a token, Haxball's captcha gives one: a popup on desktop, a native window on Android.
    // Skipping it creates a room without a link (the host can add a token later with /token).
    if (!tokenToUse && !skipCaptcha) {
      if (isAndroid) {
        let solved = null;
        try {
          solved = await solveCaptcha(null);
        } catch (err) {
          if (String(err?.message ?? err) !== "cancelled") console.error("Captcha failed", err);
        }
        if (solved) {
          setToken(solved);
          handleCreate(solved);
        } else if (window.confirm(t("Create the room without a link? Nobody can join until you set a token with /token."))) {
          handleCreate("", { skipCaptcha: true });
        }
      } else {
        askCaptcha((solved) => handleCreate(solved));
      }
      return;
    }
    const geo = player.geo || await window.API.Utils.getGeo();
    setPlayerField('geo', geo);
    await createRoom({
      name,
      password,
      maxPlayerCount: maxPl,
      showInRoomList,
      storage: { player_name: player.name, avatar: player.avatar, player_auth_key: player.authKey, geo: player.geo },
      token: tokenToUse || ""
    });
    setRoomCreated(true);
  };

  // Haxball's reCAPTCHA in a popup; gives a room token.
  const askCaptcha = (then) => setPopup({
    component: Recaptcha,
    props: {
      roomData: null,
      onSuccess: (solved) => {
        setPopup(null);
        setToken(solved);
        then?.(solved);
      },
      onSkip: then ? () => {
        setPopup(null);
        handleCreate("", { skipCaptcha: true });
      } : undefined,
    },
  });

  const openExternal = (url) => (e) => {
    e.preventDefault();
    if (isAndroid) {
      // Solves the captcha in a native window and fills in the host token.
      solveCaptcha(null).then(setToken).catch((err) => {
        if (String(err?.message ?? err) !== "cancelled") console.error("Captcha failed", err);
      });
    } else if (window.nw) {
      askCaptcha();
    } else {
      window.open(url, '_blank');
    }
  };

  if (loading) return <div>{t("Connecting...")}</div>
  if (error) return <div className="connect-error">Error: {String(error)}</div>;
  if (roomCreated) return <Game roomRef={roomRef} />;

  return (
    <div className="create-room-view">
      <Popup PopupComponent={popup?.component} popupComponentProps={{...popup?.props}} closePopup={()=>setPopup(null)} />
      <div className="dialog">
        <h1>{t("Create room")}</h1>

        <div className="label-input">
          <label>{t("Room name:")}</label>
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </div>

        <div className="label-input">
          <label>{t("Password:")}</label>
          <input value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>

        <div className="label-input">
          <label>{t("Max players:")}</label>
          <select value={maxPl} onChange={(e) => setMaxPl(Number(e.target.value))}>
            {Array.from({ length: 19 }, (_, i) => i + 2).map(n => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </div>

        <div className="label-input">
          <label>{t("Token:")} <a href="https://www.haxball.com/headlesstoken" onClick={openExternal('https://www.haxball.com/headlesstoken')}>{t("get")}</a></label>
          <input value={token} onChange={(e) => setToken(e.target.value)} />
        </div>

        <button onClick={() => setShowInRoomList(p => !p)}>
          {t("Show in room list:")} {showInRoomList ? t("Yes") : t("No")}
        </button>

        <div className="row">
          <button onClick={() => window.history.back()}>{t("Cancel")}</button>
          <button onClick={() => handleCreate(token)}>{t("Create")}</button>
        </div>
      </div>
    </div>
  );
}
