import React, { useState, useEffect, useCallback, useRef } from "react";
import { useParams, useLocation, useNavigate } from "react-router-dom";
import useRoomJoin from "../../hooks/useRoomJoin.jsx";
import Game from "../game/Game.jsx";
import ConnectingState from "./components/ConnectingState.jsx";
import ErrorConnection from "./components/ErrorConnection.jsx";
import Popup from "../../components/Popup.jsx";
import InputDialog from "../../components/InputDialog.jsx";
import Recaptcha from "./Recaptcha.jsx";
import { isAndroid, solveCaptcha } from "../../platform/index.js";
import { t, useT } from "../../i18n/index.js";
import { emit as emitClientEvent } from "../plugins/clientPlugins.js";

// Why joining failed, as client plugins get it in the "joinFailed" event.
function failureReason(err) {
  const codes = window.API?.Errors?.ErrorCodes ?? {};
  switch (err?.code) {
    case codes.RoomFull: return "full";
    case codes.WrongPassword: return "password";
    case codes.BannedBefore: return "banned";
    case codes.KickedNow: return "kicked";
    case codes.RoomClosed: return "closed";
    default: return "other";
  }
}

export default function JoinRoom() {
  useT();
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [joined, setJoined] = useState(false);
  const [cancel, setCancel] = useState(null);
  const [disconnectedMessage, setDisconnectedMessage] = useState(null);
  const [popup, setPopup] = useState(null);
  const cancelRef = useRef(null);
  const { roomRef, loading, connInfo, joinRoom } = useRoomJoin();

  const closePopup = useCallback(() => {
    setPopup(null);
  }, []);

  /** Shows a styled password dialog, returns a Promise<string|null> */
  const askPassword = useCallback(() => {
    return new Promise((resolve) => {
      setPopup({
        component: InputDialog,
        props: {
          title: t("Incorrect password"),
          message: t("The room requires a password. Please try again:"),
          placeholder: t("Enter password…"),
          inputType: "password",
          submitText: t("Retry"),
          cancelText: t("Back"),
          onSubmit: (value) => {
            closePopup();
            resolve(value);
          },
          onCancel: () => {
            closePopup();
            resolve(null);
          },
        },
      });
    });
  }, [closePopup]);

  /** Core join logic – can be called recursively on password failure */
  const attemptJoin = useCallback((roomId, password, recaptchaVal) => {
    // ensure any previous pending join is cancelled before attempting a fresh join
    cancelRef.current?.();
    cancelRef.current = null;
    setCancel(null);
    setDisconnectedMessage(null);
    emitClientEvent("beforeJoin", { roomId });

    joinRoom({
      id: roomId,
      password,
      recaptchaVal,
      recaptchaFn: () => {
        if (isAndroid) {
          // The captcha opens in a native window that is on haxball.com, as the room requires.
          solveCaptcha(roomId)
            .then((token) => {
              cancelRef.current?.();
              attemptJoin(roomId, password, token);
            })
            .catch((err) => {
              const msg = String(err?.message ?? err);
              if (msg === "cancelled") navigate("/RoomList");
              else setDisconnectedMessage(t("Captcha failed: {error}", { error: msg }));
            });
          return;
        }
        setPopup({
          component: Recaptcha,
          props: {
            roomData: { roomId },
            onCancel: () => {
              closePopup();
              cancelRef.current?.();
              navigate("/RoomList");
            },
            onSuccess: (token) => {
              closePopup();
              // cancel any stale join and retry with the token
              cancelRef.current?.();
              attemptJoin(roomId, password, token);
            },
          },
        });
      },
      onOpen: () => {
        setJoined(true)
      },
      onClose: async (err) => {
        const msg = err?.toString?.() ?? String(err);
        // Plugins may retry (e.g. wait for a free spot); ignored once the player left this screen.
        emitClientEvent("joinFailed", {
          roomId,
          reason: failureReason(err),
          code: err?.code ?? null,
          message: msg,
          retry: () => {
            if (mountedRef.current) attemptJoin(roomId, password, null);
          },
        });
        const isPasswordError =
          /password/i.test(msg) || /wrong/i.test(msg) || /incorrect/i.test(msg);

        if (isPasswordError) {
          const newPassword = await askPassword();
          if (newPassword === null) {
            navigate("/RoomList");
            return;
          }
          attemptJoin(roomId, newPassword, null);
        } else {
          setDisconnectedMessage(msg);
        }
      },
    }).then((cancelFn) => {
      // store cancel function both in state and ref for consistent cleanup
      setCancel(() => cancelFn);
      cancelRef.current = cancelFn;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joinRoom, askPassword, navigate, closePopup]);

  // cleanup pending join on unmount
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      try { cancelRef.current?.(); } catch (e) {}
    };
  }, []);

  useEffect(() => {
    if (!id) return;
    attemptJoin(id, location.state?.password || null, null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const popupModal = (
    <Popup
      PopupComponent={popup?.component}
      popupComponentProps={popup?.props}
      closePopup={closePopup}
    />
  );

  // Use early returns (same pattern as original) so only one view shows at a time
  if (loading && connInfo) return (<>{popupModal}<ConnectingState cancel={cancel} connInfo={connInfo} /></>);
  if (disconnectedMessage) return (<>{popupModal}<ErrorConnection message={disconnectedMessage} /></>);
  if (joined) return <>{popupModal}<Game roomRef={roomRef} /></>;

  // Still loading but no connInfo yet, or password popup is showing
  return popupModal;
}
