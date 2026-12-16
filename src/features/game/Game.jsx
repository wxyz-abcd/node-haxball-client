import React, { useEffect, useRef, useState, useMemo } from "react";
import { createGameRenderer } from './createGameRenderer.js';
import setGameInputs from "./gameInput.js";
import { createBenchmark } from "./benchmark.js";
import { installExtrapolationCache } from "./extrapolationCache.js";
import { usePlayerData } from '../../hooks/usePlayerData.jsx';
import LeaveRoomPopup from "./components/popups/LeaveRoomPopup.jsx";
import RoomLinkPopup from "./components/popups/RoomLinkPopup.jsx";
import { HEADLESS_TOKEN_URL, applyRoomToken, roomLinkFor } from "../rooms/haxballCaptcha.js";
import StadiumPickPopup from "./components/popups/StadiumPickPopup.jsx";
import SettingsPopup from '../../components/SettingsPopup.jsx'
import { downloadFile } from "../../utils/downloadFile.js";
import ChatBox from './components/ChatBox.jsx';
import RoomHeader from './components/RoomHeader.jsx';
import GameCanvas from './components/GameCanvas.jsx';
import GameStateGUI from './components/GameStateGUI.jsx';
import chatSnd from "../../assets/sounds/chat.ogg"
import crowdSnd from "../../assets/sounds/crowd.ogg"
import goalSnd from "../../assets/sounds/goal.ogg"
import highlightSnd from "../../assets/sounds/highlight.wav"
import joinSnd from "../../assets/sounds/join.ogg"
import kickSnd from "../../assets/sounds/kick.ogg"
import leaveSnd from "../../assets/sounds/leave.ogg"
import Popup from '../../components/Popup.jsx'
import { useCallback } from "react";
import SoundButton from "./components/SoundButton.jsx";
import TouchControls from "./components/TouchControls.jsx";
import ChatIcon from "./components/ChatIcon.jsx";
import { nearestZoomLevel } from "./zoom.js";
import PluginButtons from "../plugins/PluginButtons.jsx";
import { drawOverlays, emit as emitClientEvent, frameRendered, hasOverlays, isHudHidden, pingChanged, playerLeftRoom, runChatCommand, setCurrentRoom } from "../plugins/clientPlugins.js";
import { wantsTouchControls } from "../../platform/index.js";
import { getRoomSession } from './roomSession.js';
import { t, useT } from "../../i18n/index.js";

function Sound(volume) {
  this.audio = new (window.AudioContext || window.webkitAudioContext)();
  this.gain = this.audio.createGain();
  this.gain.gain.value = volume;
  this.gain.connect(this.audio.destination);
  this.loadSound = (path) => {
    return fetch(path).then(res => {
      if (!res.ok) throw new Error("failed load");
      return res.arrayBuffer();
    }).then(buf => new Promise((resolve, reject) =>
      this.audio.decodeAudioData(buf, resolve, reject)
    ));
  };
  this.playSound = (sound) => {
    if (!sound) return;
    const src = this.audio.createBufferSource();
    src.buffer = sound;
    src.connect(this.gain);
    src.start();
  };
}

export default function Game({ roomRef, usingCustomAPI }) {
  useT();
  const API = useMemo(()=>(usingCustomAPI || window.API), [usingCustomAPI]);
  const session = useMemo(() => getRoomSession(roomRef.current, API), [roomRef, API]);
  const { player, setPlayerField } = usePlayerData();
  const [roomName, setRoomName] = useState(null);
  const [stadiumName, setStadiumName] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [showRoomView, setShowRoomView] = useState(false);
  const [players, setPlayers] = useState([]);
  const [teamsLocked, setTeamsLocked] = useState(true);
  const [gameStarted, setGameStarted] = useState(false);
  const [popup, setPopup] = useState(null);
  const [timeLimit, setTimeLimit] = useState(0);
  const [scoreLimit, setScoreLimit] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const canvasRef = useRef(null);
  const chatInput = useRef(null);
  const soundInstanceRef = useRef(null);
  const soundRef = useRef(null);
  const [uiVisible, setUiVisible] = useState(true);
  const uiVisibleRef = useRef(true);
  const [rendererObj, setRendererObj] = useState(null);
  const timerRef = useRef(null);
  const keysHandlerRef = useRef(null);
  const [touchControls] = useState(wantsTouchControls);
  const onTouchKeys = useCallback((bits) => keysHandlerRef.current?.setTouchBits(bits), []);
  const onTouchChat = useCallback(() => chatInput.current?.focus(), []);
  const onTouchView = useCallback(() => {
    const { viewA = 1, viewB = 3 } = playerRef.current.touch ?? {};
    keysHandlerRef.current?.toggleView(viewA, viewB);
  }, []);
  const benchmarkRef = useRef(null);
  const playerRef = useRef(player);
  useEffect(() => {
    playerRef.current = player;
  });

  const showUI = useCallback(() => {
    if (!uiVisibleRef.current) {
      uiVisibleRef.current = true;
      setUiVisible(true);
    }
  }, []);

  const hideUI = useCallback(() => {
    if (uiVisibleRef.current) {
      uiVisibleRef.current = false;
      setUiVisible(false);
    }
  }, []);

  const requestLock = () => {
    // Pointer lock only makes sense with a mouse; on a touch screen it just fails.
    if (!player.chat.alwaysHide || touchControls) return;
    const canvas = canvasRef.current;
    try {
      canvas?.requestPointerLock()?.catch?.(() => {});
    } catch {
      // not supported here
    }
  };

  const handleActivity = useCallback(() => {
    if (document.activeElement === chatInput.current) return;

    clearTimeout(timerRef.current);

    showUI();

    if (
      player.chat.alwaysHide &&
      !showRoomView &&
      document.pointerLockElement !== canvasRef.current
    ) {
      requestLock();
    }

    timerRef.current = setTimeout(() => {
      if (document.activeElement === chatInput.current) return;

      hideUI();
    }, 3000);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player.chat.alwaysHide, showRoomView, showUI, hideUI]);

  const getPlayerField = useCallback((field) => {
    return playerRef.current[field];
  }, []);

  const chatApi = useMemo(()=>({
    receiveChatMessage: (nick, msg) => {
      session.addRow({ type: 0, content: nick + ": " + msg });
    },
    receiveAnnouncement: (msg, color, style) => {
      session.addRow({ type: 1, content: msg, color, font: style });
    },
    receiveNotice: (msg) => {
      session.notice(msg);
    },
    focusOnChat: () => {
      if (document.activeElement === chatInput.current) canvasRef.current.focus();
      else chatInput.current.focus();
      handleActivity();
    },
    blurChat: () => chatInput.current.blur(),
  }), [handleActivity, session]);

  const analyzeChatCommand = useCallback((msg) => {
    if (!msg || msg.charAt(0) !== "/") return false;
    const room = roomRef.current;
    const tokens = msg.substring(1).split(" ");
    var { parseHexInt } = API.Utils;
    switch (tokens[0]) {
      case "avatar":
        if (tokens[1]) {
          room.setAvatar(tokens[1]);
          setPlayerField('avatar', tokens[1]);
          chatApi.receiveNotice(t("Avatar set"));
        }
        break;
      case "clear_avatar":
        room.setAvatar(null);
        setPlayerField('avatar', null);
        chatApi.receiveNotice(t("Avatar cleared"));
        break;
      case "checksum":
        var cs = room.stadium.calculateChecksum();
        if (!cs)
          chatApi.receiveNotice(t('Current stadium is original: "{name}"', { name: room.stadium.name }))
        else
          chatApi.receiveNotice(t('Stadium: "{name}" (checksum: {checksum})', { name: room.stadium.name, checksum: cs }))
        break;
      case "clear_bans":
        if (room.isHost) {
          room.clearBans(null);
          chatApi.receiveNotice(t("All bans have been cleared"));
        }
        else
          chatApi.receiveNotice(t("Only the host can clear bans"));
        break;
      case "set_password":
        if (tokens.length == 2) {
          if (room.isHost) {
            room.setProperties({ password: tokens[1] });
            chatApi.receiveNotice(t("Password set"));
          }
          else
            chatApi.receiveNotice(t("Only the host can change the password"));
        }
        break;
      case "clear_password":
        if (room.isHost) {
          room.setProperties({ password: null });
          chatApi.receiveNotice(t("Password cleared"));
        }
        else
          chatApi.receiveNotice(t("Only the host can change the password"));
        break;
      case "colors":
        try {
          var teamId = (tokens[1] == "blue") ? 2 : 1;
          var angle = tokens[2];
          if (angle == "clear") {
            angle = 0;
            msg = [];
          }
          else
            msg.splice(0, 3);
          room.setTeamColors(teamId, angle, ...msg.map(c => parseHexInt("0x" + c)));
        } catch (g) {
          chatApi.receiveNotice(msg.toString());
        }
        break;
      case "extrapolation":
        if (tokens.length == 2) {
          const value = parseHexInt(tokens[1]);
          if (value != null) { // && -200 <= msg && 200 >= msg
            room.renderer.extrapolation = value;
            chatApi.receiveNotice(t("Extrapolation set to {value} msec", { value }));
            setPlayerField("extrapolation", value);
          }
          else
            chatApi.receiveNotice(t("Extrapolation must be a value between -200 and 200 milliseconds"));
        }
        else
          chatApi.receiveNotice(t("Extrapolation requires a value in milliseconds."));
        break;
      case "handicap":
        if (tokens.length == 2) {
          const value = parseHexInt(tokens[1]);
          if (value != null) { // && 0 <= msg && 300 >= msg
            room.setHandicap(value);
            chatApi.receiveNotice(t("Ping handicap set to {value} msec", { value }));
          }
          else
            chatApi.receiveNotice(t("Ping handicap must be a value between 0 and 300 milliseconds"));
        }
        else
          chatApi.receiveNotice(t("Ping handicap requires a value in milliseconds."));
        break;
      case "kick_ratelimit":
        if (tokens.length < 4)
          chatApi.receiveNotice(t("Usage: {usage}", { usage: "/kick_ratelimit <min> <rate> <burst>" }));
        else {
          var d = parseHexInt(tokens[1]), e = parseHexInt(tokens[2]);
          const value = parseHexInt(tokens[3]);
          if (d == null || e == null || value == null)
            chatApi.receiveNotice(t("Invalid arguments"));
          else
            room.setKickRateLimit(d, e, msg);
        }
        break;
      case "recaptcha":
        if (!room.isHost)
          chatApi.receiveNotice(t("Only the host can set recaptcha mode"));
        else
          try {
            if (tokens.length == 2) {
              switch (tokens[1]) {
                case "off":
                  e = false;
                  break;
                case "on":
                  e = true;
                  break;
                default:
                  throw null;
              }
              room.setRecaptcha(e);
              chatApi.receiveNotice(e ? t("Room join Recaptcha enabled") : t("Room join Recaptcha disabled"));
            }
            else
              throw null;
          } catch (g) {
            chatApi.receiveNotice(t("Usage: {usage}", { usage: "/recaptcha <on|off>" }));
          }
        break;
      case "token": {
        // /token <token>: gives the room a token (e.g. after "Continue without captcha"), so it gets a link.
        if (!room.isHost) {
          chatApi.receiveNotice(t("Only the host can set the room token"));
          break;
        }
        const value = tokens.slice(1).join("").trim();
        if (!value) {
          chatApi.receiveNotice(t("Usage: {usage}", { usage: "/token <token>" }));
          chatApi.receiveNotice(t("Get a token at {url}", { url: HEADLESS_TOKEN_URL }));
          break;
        }
        chatApi.receiveNotice(t("Checking the token with Haxball..."));
        applyRoomToken(room, value)
          .then(({ roomId }) => chatApi.receiveNotice(t("Haxball accepted the token. Room link: {link} (it works in about 20 seconds, once the room reconnects)", { link: roomLinkFor(roomId, room.password != null) })))
          .catch(() => chatApi.receiveNotice(t("Haxball did not accept this token. Check that it is valid and recent.")));
        break;
      }
      case "bench": {
        // /bench [seconds] [label] [external]  |  /bench stop
        const bench = benchmarkRef.current;
        if (!bench) {
          chatApi.receiveNotice(t("Benchmark is not ready yet (renderer still loading)."));
        } else if (tokens[1] === "stop") {
          bench.stop();
        } else {
          const seconds = tokens[1] ? Number(tokens[1]) : undefined;
          if (seconds !== undefined && !(seconds > 0)) chatApi.receiveNotice(t("Usage: {usage}", { usage: "/bench [seconds] [label] [external] [bots=N] [stadium=Name]  |  /bench stop" }));
          else {
            // Extra words: "external", "bots=<n>", "stadium=<name>"; everything else forms the label.
            // stadium= may be a path to an .hbs file containing spaces, so it is matched on the raw text.
            const stadiumMatch = msg.match(/stadium=(.+?\.hbs|\S+)/i);
            const stadium = stadiumMatch ? stadiumMatch[1] : null;
            const rest = (stadiumMatch ? msg.replace(stadiumMatch[0], "") : msg).split(" ").slice(2).filter(Boolean);
            const option = (name) => rest.find((t) => t.startsWith(name + "="))?.slice(name.length + 1);
            const external = rest.includes("external");
            const bots = Math.max(0, Math.min(60, Number(option("bots")) || 0));
            const label = rest.filter((t) => t !== "external" && !t.includes("=")).join("_");
            bench.start(seconds, label, { external, bots, stadium });
          }
        }
        break;
      }
      case "store":
        var f = room.stadium;
        if (!f.isCustom) {
          chatApi.receiveNotice(t("Can't store default stadium."));
        } else {
          const request = window.indexedDB.open("stadiums", 1);
          request.onupgradeneeded = function (event) {
            const db = event.target.result;
            if (!db.objectStoreNames.contains("stadiums")) {
              db.createObjectStore("stadiums", { autoIncrement: true });
            }
          };
          request.onsuccess = function (event) {
            const db = event.target.result;
            const transaction = db.transaction(["stadiums"], "readwrite");
            const objectStore = transaction.objectStore("stadiums");
            const addRequest = objectStore.add(API.Utils.exportStadium(f), );
            addRequest.onsuccess = function (event) {
              chatApi.receiveNotice(t("Stadium stored successfully."));
            };
          };
          request.onerror = function (event) {
            chatApi.receiveNotice(t("Error occurred while storing stadium."));
          };
          //chatApi.receiveNotice("Not implemented to keep the web examples simple.");
        }
        break;
      default:
        // Commands added by client plugins (app.addChatCommand).
        if (!runChatCommand(tokens[0], tokens.slice(1), { room }))
          chatApi.receiveNotice(t("Unknown command: {command}", { command: tokens[0] }));
    }
    return true;
  }, [API.Utils, chatApi, roomRef, setPlayerField]);

  const onChatSubmit = useCallback((value) => {
    if (value.length > 0 && !analyzeChatCommand(value)) {
      roomRef.current?.sendChat(value);
    }
  }, [analyzeChatCommand, roomRef]);

  const make2Digits = useCallback((a) => {
    let s = String(a || "");
    while (s.length < 2) s = "0" + s;
    return s;
  }, []);

  const handleRec = useCallback(() => {
    if (!roomRef.current) return;
    if (roomRef.current.isRecording()) {
      const data = roomRef.current.stopRecording();
      const date = new Date();
      const fileName = `HBReplay-${date.getFullYear()}-${make2Digits(date.getMonth() + 1)}-${make2Digits(date.getDate())}-${make2Digits(date.getHours())}h${make2Digits(date.getMinutes())}m.hbr2`;
      downloadFile(fileName, "octet/stream", data);
      setIsRecording(false);
    } else {
      roomRef.current.startRecording();
      setIsRecording(true);
    }
  }, [make2Digits, roomRef]);

  const handleLeave = useCallback(() => setPopup({
    component: LeaveRoomPopup, 
    props: {
      room: roomRef.current,
      showPopup: setPopup
    }
  }), [roomRef]);
  const handleLink = useCallback(() => setPopup({
    component: RoomLinkPopup,
    props: {
      link:roomRef.current?.link,
      room: roomRef.current,
      showPopup: setPopup
    }
  }), [roomRef]);
  const handleStadiumPick = useCallback(() => setPopup({
    component: StadiumPickPopup,
    props: {
      room:roomRef.current,
      showPopup:setPopup
    }
  }), [roomRef]);
  const handleSettings = useCallback(()=>setPopup({
    component: SettingsPopup,
    props: {
      roomRef: roomRef?.current
    }

  }), [roomRef]);

  const handleMenu = useCallback(() => setShowRoomView(prev => !prev), []);

  // Client plugins: they know which room the player is in, and can draw over the field.
  useEffect(() => {
    const room = roomRef.current;
    setCurrentRoom(room, canvasRef.current);
    emitClientEvent("roomJoined", { room, isHost: !!room?.isHost });
    return () => {
      setCurrentRoom(null);
      emitClientEvent("roomLeft", { room });
    };
  }, [roomRef]);

  const overlayRef = useRef(null);
  const overlayDirtyRef = useRef(false);
  // Runs after every rendered frame; the overlay canvas is only touched while a plugin draws on it.
  const drawPluginOverlays = (state) => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    if (!hasOverlays()) {
      if (overlayDirtyRef.current) {
        overlay.getContext("2d").clearRect(0, 0, overlay.width, overlay.height);
        overlayDirtyRef.current = false;
      }
      return;
    }
    const width = overlay.clientWidth, height = overlay.clientHeight, dpr = window.devicePixelRatio || 1;
    if (overlay.width !== Math.round(width * dpr) || overlay.height !== Math.round(height * dpr)) {
      overlay.width = Math.round(width * dpr);
      overlay.height = Math.round(height * dpr);
    }
    const ctx = overlay.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    overlayDirtyRef.current = true;
    const renderer = roomRef.current?.renderer;
    const toScreen = (x, y) => renderer?.mapToCanvas?.(x, y) ?? null;
    const origin = toScreen(0, 0), unit = toScreen(1, 0);
    drawOverlays({
      ctx,
      width,
      height,
      room: roomRef.current,
      state,
      toScreen,
      scale: origin && unit ? Math.hypot(unit.x - origin.x, unit.y - origin.y) : 1,
      paused: (state?.gameState?.pauseGameTickCounter ?? 0) > 0,
    });
  };
  
  useEffect(() => {
    const room = roomRef?.current;
    const canvas = canvasRef.current;
    if (!room || !canvas) {
      return
    };
    let cancelled = false;
    canvas.focus();
    setGameStarted(!!room.gameState);
    setPlayers([...room.players]);
    setRoomName(room.name);
    setStadiumName(room.stadium?.name || "");
    setTimeLimit(room.timeLimit);
    setScoreLimit(room.scoreLimit);
    setTeamsLocked(room.state?.teamsLocked ?? true);
    setIsAdmin(room.currentPlayer.isAdmin);
    if (!room.gameState) setShowRoomView(true);
    const s = new Sound(player.sound.gain);
    soundInstanceRef.current = s;
    soundRef.current = s;
    Promise.all([chatSnd, crowdSnd, goalSnd, highlightSnd, joinSnd, kickSnd, leaveSnd].map(url => s.loadSound(url)))
      .then(([chatB, crowdB, goalB, hiB, joinB, kickB, leaveB]) => {
        s.chat = chatB; s.crowd = crowdB; s.goal = goalB; s.highlight = hiB; s.join = joinB; s.kick = kickB; s.leave = leaveB;
      }).catch(err => { console.warn("sound load", err); });
    let defaultRendererObj;
    let uninstallExtrapolationCache = null;
    const initRenderer = async () => {
      try {
        defaultRendererObj = await createGameRenderer(API, canvas, player.renderer, {
          isCancelled: () => cancelled,
          onRequestAnimationFrame: (state) => {
            benchmarkRef.current?.onFrame(state);
            frameRendered(performance.now(), room._lastInputTime);
            defaultRendererObj?.setHudHidden(isHudHidden());
            drawPluginOverlays(state);
          },
          onPingChange: pingChanged,
        });
        if (!defaultRendererObj) return;
        setRendererObj(defaultRendererObj);
        room.setRenderer(defaultRendererObj);
        // Caches the full physics steps of extrapolation between render frames (see extrapolationCache.js).
        if (player.renderer.extrapolationCache !== false)
          uninstallExtrapolationCache = installExtrapolationCache(room);
        room.renderer.extrapolation = player.extrapolation;
        if (player.extrapolation != null) room.renderer.extrapolation = player.extrapolation;
      } catch (err) {
        console.error("Renderer init error:", err);
      }
    };
    initRenderer();

    return () => {
      cancelled = true;
      API.Callback.remove('Wheel')
      room.leave();
      uninstallExtrapolationCache?.();
      room.setRenderer(null);
      defaultRendererObj = null;
      room.renderer = null;
      if (soundRef.current && soundRef.current.audio) {
          soundRef.current.audio.close();
      }
      if (roomRef) {
          roomRef.current = null;
      }
      setPopup(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const room = roomRef?.current;
    if (!room) return;
    const s = soundRef.current;

    const updatePlayers = () => setPlayers([...room.players]);
    return session.subscribeEvents({
      onAfterStadiumChange: (stadium) => setStadiumName(stadium.name),
      onAfterTeamGoal: () => {
        if (player.sound.main) s.playSound(s.goal);
      },
      onAfterPlayerAdminChange: (id, admin) => {
        updatePlayers();
        if (id == room.currentPlayerId) setIsAdmin(admin);
      },
      onAfterPlayerTeamChange: updatePlayers,
      onAfterAutoTeams: updatePlayers,
      onAfterPlayerChat: () => {
        if (player.sound.chat) s.playSound(s.chat);
      },
      onAfterPlayerJoin: () => {
        updatePlayers();
        if (player.sound.chat) s.playSound(s.join);
      },
      onAfterPlayerLeave: (playerObj) => {
        updatePlayers();
        if (playerObj) playerLeftRoom(playerObj.id);
        if (player.sound.main) s.playSound(s.leave);
      },
      onAfterTeamsLockChange: setTeamsLocked,
      onAfterGameStop: () => {
        setShowRoomView(true);
        setGameStarted(false);
      },
      onAfterGameStart: () => {
        setShowRoomView(false);
        setGameStarted(true);
      },
      onAfterAnnouncement: (_msg, _color, _style, sound) => {
        if (sound === 1 && player.sound.chat) s.playSound(s.chat);
        if (sound === 2 && player.sound.chat) s.playSound(s.highlight);
      },
      onAfterPlayerBallKick: () => {
        if (player.sound.main) s.playSound(s.kick);
      },
      onAfterScoreLimitChange: setScoreLimit,
      onAfterTimeLimitChange: setTimeLimit,
    });
  }, [session, player.sound, roomRef]);

  useEffect(() => session.subscribe(handleActivity), [session, handleActivity]);

  // The chat stays visible while typing in it (also when opened with the touch "Chat" button),
  // and starts the auto-hide countdown again once the input loses focus.
  useEffect(() => {
    const input = chatInput.current;
    if (!input) return undefined;
    const onFocus = () => {
      clearTimeout(timerRef.current);
      showUI();
    };
    const onBlur = () => handleActivity();
    input.addEventListener("focus", onFocus);
    input.addEventListener("blur", onBlur);
    return () => {
      input.removeEventListener("focus", onFocus);
      input.removeEventListener("blur", onBlur);
    };
  }, [showUI, handleActivity]);

  // Plugins show messages in the chat with: window.dispatchEvent(new CustomEvent("hbclient:notice", { detail: { text } }))
  useEffect(() => {
    const onNotice = (e) => {
      const text = e.detail?.text;
      if (typeof text === "string" && text) session.notice(text.slice(0, 300));
    };
    window.addEventListener("hbclient:notice", onNotice);
    return () => window.removeEventListener("hbclient:notice", onNotice);
  }, [session]);

  useEffect(() => {
    const room = roomRef.current;
    const canvas = canvasRef.current;
    const chatInputEl = chatInput.current;
    const keysHandler = setGameInputs(room, () => setShowRoomView(prev => !prev), chatApi, player.keys, canvas, chatInputEl, setPlayerField, getPlayerField, rendererObj);
    keysHandlerRef.current = keysHandler;
    const benchmark = createBenchmark({
      room,
      canvas,
      getKeys: () => playerRef.current.keys,
      getPlayerField,
      notice: (msg) => chatApi.receiveNotice(msg),
    });
    benchmarkRef.current = benchmark;
    return () => {
      benchmark.dispose();
      benchmarkRef.current = null;
      keysHandler.kill();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rendererObj]);

  useEffect(() => {
    keysHandlerRef.current?.setKeys(player.keys);
  }, [player.keys]);

  const changeScoreLimit = useCallback((value) => {
    setScoreLimit(value);
    roomRef.current?.setScoreLimit(value);
  }, [roomRef]);
  const changeTimeLimit = useCallback((value) => {
    setTimeLimit(value);
    roomRef.current?.setTimeLimit(value);
  }, [roomRef]);

  const rafRef = useRef(null);

  useEffect(() => {
    const onMouseMove = () => {
      if (rafRef.current) return;

      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        handleActivity();
      });
    };

    window.addEventListener("mousemove", onMouseMove);

    return () => {
      window.removeEventListener("mousemove", onMouseMove);

      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, [handleActivity]);
  
  const uiClass = gameStarted && !player.chat.neverHide && !uiVisible && !showRoomView ? "auto-hide-ui hidden" : "";
  const viewClass = gameStarted && !player.cursor.neverHide && !uiVisible && !showRoomView ? "game-view hide-cursor" : "game-view";

  return (
    <div tabIndex={-1} className={viewClass} style={{ "--chat-opacity": `${player.chat.opacity}`}}>
      <div className="gameplay-section">
        <div className="game-state-view" style={{visibility: !gameStarted ? 'hidden' : 'visible'}}>
          <div className="bar-container" style={{pointerEvents:'none'}}>
            <GameStateGUI roomRef={roomRef} />
          </div>
          <GameCanvas canvasRef={canvasRef} />
          <canvas ref={overlayRef} className="plugin-overlay" />
        </div>
      </div>

      {touchControls && gameStarted && !showRoomView ? (
        <TouchControls
          onChange={onTouchKeys}
          onViewPress={onTouchView}
          viewLevel={nearestZoomLevel(player.renderer.zoomCoeff)}
          mode={player.touch?.movement}
          opacity={player.touch?.opacity}
          layout={player.touch?.layout}
        />
      ) : null}

      <div className={`top-section`} style={{zIndex: showRoomView ? 2 : 0}}>
        {showRoomView ? (
          <RoomHeader
            roomRef={roomRef}
            roomName={roomName}
            stadiumName={stadiumName}
            isAdmin={isAdmin}
            teamsLocked={teamsLocked}
            gameStarted={gameStarted}
            timeLimit={timeLimit}
            scoreLimit={scoreLimit}
            setTimeLimit={changeTimeLimit}
            setScoreLimit={changeScoreLimit}
            handleRec={handleRec}
            isRecording={isRecording}
            handleLink={handleLink}
            handleLeave={handleLeave}
            handleStadiumPick={handleStadiumPick}
            players={players}
            setPopup={setPopup}
          />
        ) : null}
      </div>

      <div tabIndex={-1} className={`bottom-section ${uiClass}`} style={{zIndex:2, width:'50vw'}}>

        <ChatBox
          session={session}
          onChatSubmit={onChatSubmit}
          chatInputRef={chatInput}
          height={player.chat.height}
          chat={player.chat}
          setPlayerField={setPlayerField}
          roomRef={roomRef}
        />

        <div className="bottom-spacer" />
      </div>

      <div className={`buttons`} style={{zIndex:2}}>
        {touchControls && (
          // Touch screens have no Enter key to open the chat, and it may be hidden during play.
          <button data-hook="chat" onClick={onTouchChat} aria-label={t("Chat")}><ChatIcon /></button>
        )}
        <SoundButton sound={player.sound} soundInstance={soundInstanceRef.current} setPlayerField={setPlayerField}></SoundButton>
        <button data-hook="menu" disabled={!gameStarted} onClick={handleMenu}><i className="icon-menu" />{t("Menu")}<span className="tooltip">{t("Toggle room view")} [Escape]</span></button>
        <PluginButtons place="game" />
        <button data-hook="settings" onClick={handleSettings}><i className="icon-cog" /></button>
      </div>
      <Popup PopupComponent={popup?.component} closePopup={()=>setPopup(null)} popupComponentProps={popup?.props} ></Popup>
    </div>
  );
}
