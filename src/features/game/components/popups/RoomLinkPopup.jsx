import { useEffect, useState } from "react";
import { t, useT } from "../../../../i18n/index.js";
import { HEADLESS_TOKEN_URL, ROOM_TOKEN_RECONNECT_MS, applyRoomToken, isRealRoomLink, roomLinkFor } from "../../../rooms/haxballCaptcha.js";

// After an accepted token, how long to wait for the room to reconnect before saying it is taking long.
const LINK_WAIT_MS = ROOM_TOKEN_RECONNECT_MS + 40000;

function openExternal(e) {
  e.preventDefault();
  if (window.nw) window.nw.Shell.openExternal(HEADLESS_TOKEN_URL);
  else window.open(HEADLESS_TOKEN_URL, "_blank");
}

// Text with a clickable {url} in it.
function WithTokenLink({ text }) {
  const [before, after] = t(text, { url: "\u0000" }).split("\u0000");
  return (
    <p>
      {before}
      <a href={HEADLESS_TOKEN_URL} onClick={openExternal}>{HEADLESS_TOKEN_URL}</a>
      {after}
    </p>
  );
}

// A room created without a token ("Continue without captcha", or a rejected token) is not
// registered in Haxball's backend: it has no link and nobody can connect until it gets one.
// The host can paste a token here (same as /token); the link shows up once Haxball accepts it.
function RoomLink({ link: initialLink, room, showPopup }) {
  useT();
  const [link, setLink] = useState(initialLink);
  const [token, setToken] = useState("");
  // idle | checking (asking Haxball) | waiting (accepted, room reconnecting) | rejected | slow (still not reconnected)
  const [phase, setPhase] = useState("idle");

  // Follow the room's own link while the popup is open (it is ".../play?c=null" while the room
  // is not connected to Haxball, e.g. during the reconnection after a new token).
  useEffect(() => {
    if (!room) return;
    const timer = setInterval(() => {
      if (!isRealRoomLink(room.link)) return;
      setLink(room.link);
      setPhase((p) => (p === "waiting" || p === "slow" ? "idle" : p));
    }, 500);
    return () => clearInterval(timer);
  }, [room]);

  useEffect(() => {
    if (phase !== "waiting") return;
    const timer = setTimeout(() => setPhase("slow"), LINK_WAIT_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  const copyLink = () => {
    navigator.clipboard.writeText(link);
  };

  const submitToken = (e) => {
    e.preventDefault();
    const value = token.trim();
    if (!value || !room) return;
    setPhase("checking");
    applyRoomToken(room, value)
      .then(({ roomId }) => {
        // The id is the link already; it works once the room reconnects with the new token.
        setLink(roomLinkFor(roomId, room.password != null));
        setPhase("waiting");
      })
      .catch(() => setPhase("rejected"));
  };
  const busy = phase === "checking" || phase === "waiting";

  if (!isRealRoomLink(link)) return (
    <form className="dialog basic-dialog room-link-view" onSubmit={submitToken}>
      <h1>{t("Room link")}</h1>
      <WithTokenLink text="This room has no link, so nobody can connect to it. It needs a valid token, which you can get at {url}." />
      {room?.isHost && (
        <>
          <input
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder={t("Paste the token here")}
            autoFocus
          />
          {phase === "checking" && <p>{t("Checking the token with Haxball...")}</p>}
          {phase === "rejected" && <p className="recaptcha-error">{t("Haxball did not accept this token. Check that it is valid and recent.")}</p>}
        </>
      )}
      <div className="buttons">
        <button type="button" onClick={() => showPopup(null)}>{t("Close")}</button>
        {room?.isHost && <button type="submit" disabled={!token.trim() || busy}>{t("Set token")}</button>}
      </div>
    </form>
  );
  return (
    <div className="dialog basic-dialog room-link-view">
      <h1>{t("Room link")}</h1>
      <p>{t("Use this url to link others directly into this room.")}</p>
      <input readOnly value={link}></input>
      {phase === "waiting" && <p>{t("The room is reconnecting to Haxball with the new token: the link works in about 20 seconds.")}</p>}
      {phase === "slow" && <p className="recaptcha-error">{t("The room has not reconnected to Haxball yet, so the link may not work. Wait a bit longer or try another token.")}</p>}
      <div className="buttons">
        <button onClick={() => showPopup(null)}>{t("Close")}</button>
        <button onClick={copyLink}>{t("Copy to clipboard")}</button>
      </div>
    </div>
  );
}

export default RoomLink;
