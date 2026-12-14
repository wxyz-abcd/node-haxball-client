import { useEffect, useRef, useState } from "react";
import { t, useT, getLanguage } from "../../i18n/index.js";
import { CAPTCHA_PAGE, requestToken } from "./haxballCaptcha.js";

const RECAPTCHA_LANGUAGES = { english: "en", spanish: "es", portuguese: "pt-BR", turkish: "tr" };

// Haxball's Google reCAPTCHA (the one haxball.com/play shows), solved inside the client.
// roomData = { roomId } to join that room, or null to create a room.
// Calls onSuccess(token): a client token for the room, or a room token for Room.create.
// onSkip (optional): shows "Continue without captcha" (a room without a token has no link).
export default function Recaptcha({ onSuccess, onCancel, onClose, onSkip, roomData }) {
  useT();
  const roomId = roomData?.roomId ?? null;
  const [sitekey, setSitekey] = useState(null);
  const [status, setStatus] = useState("loading"); // loading | ready | checking | error
  const [error, setError] = useState(null);
  const holderRef = useRef(null);
  const widgetRef = useRef(null); // { win, id }
  const doneRef = useRef(false);
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;

  const finish = (token) => {
    if (doneRef.current) return;
    doneRef.current = true;
    onSuccessRef.current?.(token);
  };

  // Which sitekey Haxball wants (or a token right away, if no captcha is needed).
  useEffect(() => {
    let alive = true;
    requestToken({ roomId })
      .then((answer) => {
        if (!alive) return;
        if (answer.token) finish(answer.token);
        else setSitekey(answer.sitekey);
      })
      .catch((err) => {
        if (!alive) return;
        setStatus("error");
        setError(t("Could not reach Haxball: {error}", { error: String(err?.message ?? err) }));
      });
    return () => { alive = false; };
  }, [roomId]);

  // The reCAPTCHA only works on Haxball's domain, so it is drawn inside a page of www.haxball.com.
  useEffect(() => {
    if (!sitekey) return;
    let alive = true;
    const iframe = document.createElement("iframe");
    // NW.js: let the app reach into the frame (it is on another site) and ignore X-Frame-Options.
    iframe.setAttribute("nwdisable", "");
    iframe.setAttribute("nwfaketop", "");
    iframe.className = "recaptcha-frame";

    const solved = async (rcr) => {
      if (!alive) return;
      setStatus("checking");
      try {
        const answer = await requestToken({ roomId, rcr });
        if (!alive) return;
        if (answer.token) return finish(answer.token);
        setStatus("error");
        setError(t("Haxball did not accept the captcha. Try again."));
      } catch (err) {
        if (!alive) return;
        setStatus("error");
        setError(t("Could not reach Haxball: {error}", { error: String(err?.message ?? err) }));
      }
      const { win, id } = widgetRef.current ?? {};
      try { win?.grecaptcha?.reset(id); } catch { /* the frame is gone */ }
    };

    iframe.onload = () => {
      if (!alive) return;
      let win, doc;
      try {
        win = iframe.contentWindow;
        doc = win.document;
      } catch (err) {
        setStatus("error");
        setError(t("Could not reach Haxball: {error}", { error: String(err?.message ?? err) }));
        return;
      }
      // Leave the page empty (it has Cloudflare's widget) and draw the reCAPTCHA alone.
      doc.body.innerHTML = "";
      doc.body.style.cssText = "margin:0;background:transparent;overflow:hidden";
      doc.documentElement.style.background = "transparent";
      const box = doc.createElement("div");
      box.style.cssText = "width:304px;margin:0 auto";
      doc.body.appendChild(box);
      win.__hbRecaptchaLoaded = () => {
        if (!alive) return;
        const id = win.grecaptcha.render(box, {
          sitekey,
          theme: "dark",
          callback: solved,
          "expired-callback": () => alive && setStatus("ready"),
          "error-callback": () => {
            if (!alive) return;
            setStatus("error");
            setError(t("The captcha could not load. Check your connection and try again."));
          },
        });
        widgetRef.current = { win, id };
        setStatus("ready");
      };
      const script = doc.createElement("script");
      const hl = RECAPTCHA_LANGUAGES[getLanguage()] ?? "en";
      script.src = `https://www.google.com/recaptcha/api.js?onload=__hbRecaptchaLoaded&render=explicit&hl=${hl}`;
      script.onerror = () => {
        if (!alive) return;
        setStatus("error");
        setError(t("The captcha could not load. Check your connection and try again."));
      };
      doc.head.appendChild(script);
    };
    iframe.src = CAPTCHA_PAGE;
    holderRef.current.appendChild(iframe);

    return () => {
      alive = false;
      iframe.remove();
      widgetRef.current = null;
    };
  }, [sitekey, roomId]);

  const retry = () => {
    setError(null);
    const { win, id } = widgetRef.current ?? {};
    if (win?.grecaptcha) {
      try { win.grecaptcha.reset(id); } catch { /* ignore */ }
      setStatus("ready");
    } else {
      // Nothing loaded: start over.
      setStatus("loading");
      setSitekey(null);
      requestToken({ roomId })
        .then((answer) => (answer.token ? finish(answer.token) : setSitekey(answer.sitekey)))
        .catch((err) => {
          setStatus("error");
          setError(t("Could not reach Haxball: {error}", { error: String(err?.message ?? err) }));
        });
    }
  };

  return (
    <div className="dialog recaptcha-dialog">
      <h1>{roomId != null ? t("Captcha to join the room") : t("Captcha to create the room")}</h1>
      {/* Fixed size: Google sizes the image challenge to the frame when it opens. */}
      <div ref={holderRef} className="recaptcha-holder" />
      {status === "loading" && <p>{t("Loading the captcha...")}</p>}
      {status === "checking" && <p>{t("Checking...")}</p>}
      {status === "error" && <p className="recaptcha-error">{error}</p>}
      <div className="confirm-buttons">
        <button onClick={() => (onCancel ?? onClose)?.()}>{t("Cancel")}</button>
        {status === "error" && <button onClick={retry}>{t("Retry")}</button>}
        {onSkip && (
          <button
            onClick={() => { doneRef.current = true; onSkip(); }}
            title={t("The room is created without a link: nobody can join until you set a token with /token")}
          >
            {t("Continue without captcha")}
          </button>
        )}
      </div>
    </div>
  );
}
