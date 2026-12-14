import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { usePlayerData } from "../../hooks/usePlayerData.jsx";
import { getRoomSession } from "../game/roomSession.js";
import { createGameRenderer } from "../game/createGameRenderer.js";
import ChatBox from "../game/components/ChatBox.jsx";
import GameCanvas from "../game/components/GameCanvas.jsx";
import GameStateGUI from "../game/components/GameStateGUI.jsx";
import RoomHeader from "../game/components/RoomHeader.jsx";
import { getPendingReplay, clearPendingReplay } from "./replayStore.js";
import { t, useT } from "../../i18n/index.js";

const SPEEDS = [0.25, 0.5, 1, 2, 4, 8];
const NORMAL_SPEED_INDEX = SPEEDS.indexOf(1);
const SEEK_STEP_MS = 5000;
const ZOOM_VALUES = { 1: 1.0, 2: 1.25, 3: 1.5, 4: 1.75, 5: 2, 6: 2.25, 7: 2.5 };

// Replay events that the renderer and the chat session both listen to.
const FORWARDED_EVENTS = [
  "onPlayerChat", "onAnnouncement", "onPlayerJoin", "onPlayerLeave", "onPlayerAdminChange",
  "onPlayerTeamChange", "onAutoTeams", "onStadiumChange", "onTeamsLockChange", "onGamePauseChange",
  "onGameStart", "onGameStop", "onGameEnd", "onScoreLimitChange", "onTimeLimitChange", "onTeamGoal",
  "onPlayerBallKick", "onTimeIsUp", "onPlayerChatIndicatorChange", "onPositionsReset", "onKickOff",
  "onTeamColorsChange", "onPlayerAvatarChange", "onPlayersOrderChange",
];

const noop = () => {};
const pad2 = (n) => String(n).padStart(2, "0");
function formatReplayTime(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
}

export default function ReplayPlayer() {
  const navigate = useNavigate();
  const pending = getPendingReplay();
  const replay = useMemo(() => {
    if (!pending) return null;
    try {
      const { goalMarkers, totalFrames } = window.API.Replay.readAll(pending.data);
      return { ...pending, goalMarkers, totalFrames };
    } catch (error) {
      return { error };
    }
  }, [pending]);

  if (!replay) return <Navigate to="/RoomList" replace />;
  if (replay.error) {
    return <ReplayError message={String(replay.error?.message ?? replay.error)} onClose={() => {
      clearPendingReplay();
      navigate("/RoomList");
    }} />;
  }
  return <ReplayView replay={replay} />;
}

function ReplayError({ message, onClose }) {
  useT();
  return (
    <div className="disconnected-view">
      <div className="dialog basic-dialog">
        <h1>{t("Can't open replay")}</h1>
        <p>{message}</p>
        <button onClick={onClose}>{t("Ok")}</button>
      </div>
    </div>
  );
}

function ReplayView({ replay }) {
  useT();
  const API = window.API;
  const navigate = useNavigate();
  const { player, setPlayerField } = usePlayerData();
  const playerRef = useRef(player);
  useEffect(() => { playerRef.current = player; });

  const readerRef = useRef(null);
  const rendererRef = useRef(null);
  const canvasRef = useRef(null);
  const chatInputRef = useRef(null);
  const progressRef = useRef(null);
  const tooltipRef = useRef(null);
  const timebarRef = useRef(null);
  const seekingRef = useRef(false);
  const playingRef = useRef(true);
  const speedIndexRef = useRef(NORMAL_SPEED_INDEX);

  const [error, setError] = useState(null);
  const [playing, setPlaying] = useState(true);
  const [speedIndex, setSpeedIndex] = useState(NORMAL_SPEED_INDEX);
  const [timeText, setTimeText] = useState(formatReplayTime(0));
  const [gameStarted, setGameStarted] = useState(false);
  const [showRoomView, setShowRoomView] = useState(false);
  const [players, setPlayers] = useState([]);
  const [roomName, setRoomName] = useState("");
  const [stadiumName, setStadiumName] = useState("");
  const [timeLimit, setTimeLimit] = useState(0);
  const [scoreLimit, setScoreLimit] = useState(0);
  const [teamsLocked, setTeamsLocked] = useState(true);

  // Stands in for a room so the renderer, chat, scoreboard and room view can read the replay's state.
  const roomRef = useRef(null);
  if (!roomRef.current) {
    const reader = () => readerRef.current;
    roomRef.current = {
      get state() { return reader()?.state ?? null; },
      get gameState() { return reader()?.gameState ?? null; },
      get players() { return reader()?.state.players ?? []; },
      get name() { return reader()?.state.name ?? ""; },
      get stadium() { return reader()?.state.stadium ?? null; },
      currentPlayerId: -1,
      isHost: true, // keeps the network graph hidden: a replay has no connection
      getPlayer: (id) => reader()?.state.getPlayer(id) ?? null,
      extrapolate: (ms) => reader().extrapolate(ms),
      isRecording: () => false,
      setChatIndicatorActive: noop,
      _onVariableValueChange: (addon, name, oldValue, newValue) =>
        rendererRef.current?.onVariableValueChange?.(addon, name, oldValue, newValue),
    };
  }
  const session = useMemo(() => getRoomSession(roomRef.current, API, { showControls: false }), [API]);

  const syncRoomInfo = useCallback(() => {
    const room = roomRef.current;
    const state = room.state;
    if (!state) return;
    setPlayers([...state.players]);
    setRoomName(state.name || replay.name);
    setStadiumName(state.stadium?.name ?? "");
    setTimeLimit(state.timeLimit);
    setScoreLimit(state.scoreLimit);
    setTeamsLocked(state.teamsLocked);
    setGameStarted(!!room.gameState);
    setShowRoomView(!room.gameState);
  }, [replay.name]);

  // Speed changes wait for a seek to finish: setSpeed would wake the event callbacks the seek muted.
  const applySpeed = useCallback(() => {
    const reader = readerRef.current;
    if (!reader || seekingRef.current) return;
    reader.setSpeed(playingRef.current ? SPEEDS[speedIndexRef.current] : 0);
  }, []);

  const seek = useCallback((ms) => {
    const reader = readerRef.current;
    if (!reader) return;
    const target = Math.max(0, Math.min(reader.length(), ms));
    // Rewinding replays everything from the start with events muted: drop the chat that would repeat.
    if (target < reader.getTime()) session.clear();
    seekingRef.current = true;
    reader.setTime(target);
  }, [session]);

  const setPlayingState = useCallback((value) => {
    playingRef.current = value;
    setPlaying(value);
  }, []);

  const togglePlay = useCallback(() => {
    const reader = readerRef.current;
    if (!reader) return;
    if (playingRef.current) {
      setPlayingState(false);
    } else {
      if (reader.getTime() >= reader.length()) seek(0);
      setPlayingState(true);
    }
    applySpeed();
  }, [applySpeed, seek, setPlayingState]);

  const changeSpeed = useCallback((step) => {
    const next = Math.max(0, Math.min(SPEEDS.length - 1, speedIndexRef.current + step));
    speedIndexRef.current = next;
    setSpeedIndex(next);
    applySpeed();
  }, [applySpeed]);

  const restart = useCallback(() => seek(0), [seek]);

  const leave = useCallback(() => {
    clearPendingReplay();
    navigate("/RoomList");
  }, [navigate]);

  const saveZoom = useCallback((zoomCoeff) => {
    setPlayerField("renderer", { ...playerRef.current.renderer, zoomCoeff });
  }, [setPlayerField]);

  // Reader, renderer and their teardown.
  useEffect(() => {
    const canvas = canvasRef.current;
    const room = roomRef.current;
    let cancelled = false;
    let reader;
    const callbacks = {};
    for (const name of FORWARDED_EVENTS) {
      const sessionHandler = "onAfter" + name.slice(2);
      callbacks[name] = (...args) => {
        rendererRef.current?.[name]?.(...args);
        room[sessionHandler]?.(...args);
      };
    }
    try {
      reader = API.Replay.read(replay.data, callbacks, {});
    } catch (err) {
      setError(String(err?.message ?? err));
      return;
    }
    readerRef.current = reader;
    reader.onEnd = () => setPlayingState(false);
    reader.onDestinationTimeReached = () => {
      seekingRef.current = false;
      // The renderer missed the events skipped over: rebuild it from the state that was reached.
      const renderer = rendererRef.current;
      if (reader.gameState) renderer?.onGameStart?.();
      else renderer?.onGameStop?.();
      syncRoomInfo();
      applySpeed();
    };
    syncRoomInfo();
    canvas.focus();

    createGameRenderer(API, canvas, playerRef.current.renderer, { isCancelled: () => cancelled })
      .then((renderer) => {
        if (!renderer) return;
        renderer.room = room;
        renderer.extrapolation = 0; // nothing to predict: the replay holds every frame
        renderer.initialize();
        rendererRef.current = renderer;
      })
      .catch((err) => console.error("Renderer init error:", err));

    playingRef.current = true;
    applySpeed();

    return () => {
      cancelled = true;
      rendererRef.current?.finalize();
      rendererRef.current = null;
      reader.destroy();
      readerRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replay]);

  // Room view, player list and limits follow the replay's events.
  useEffect(() => {
    const updatePlayers = () => setPlayers([...roomRef.current.players]);
    return session.subscribeEvents({
      onAfterPlayerJoin: updatePlayers,
      onAfterPlayerLeave: updatePlayers,
      onAfterPlayerAdminChange: updatePlayers,
      onAfterPlayerTeamChange: updatePlayers,
      onAfterAutoTeams: updatePlayers,
      onAfterStadiumChange: (stadium) => setStadiumName(stadium.name),
      onAfterTeamsLockChange: setTeamsLocked,
      onAfterScoreLimitChange: setScoreLimit,
      onAfterTimeLimitChange: setTimeLimit,
      onAfterGameStart: () => {
        setGameStarted(true);
        setShowRoomView(false);
      },
      onAfterGameStop: () => {
        setGameStarted(false);
        setShowRoomView(true);
      },
    });
  }, [session]);

  // Time label and progress bar, polled once per frame without re-rendering every frame.
  useEffect(() => {
    let raf;
    let lastText = null;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const reader = readerRef.current;
      if (!reader) return;
      const time = reader.getTime();
      const length = reader.length();
      if (progressRef.current) progressRef.current.style.width = `${length ? Math.min(100, (time / length) * 100) : 0}%`;
      const text = formatReplayTime(time);
      if (text !== lastText) {
        lastText = text;
        setTimeText(text);
      }
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);

  // Keyboard and mouse wheel.
  useEffect(() => {
    const canvas = canvasRef.current;
    const onKeyDown = (e) => {
      const reader = readerRef.current;
      if (!reader || e.target?.tagName === "INPUT" || e.target?.tagName === "TEXTAREA") return;
      switch (e.code) {
        case "Space":
          e.preventDefault();
          if (!e.repeat) togglePlay();
          break;
        case "ArrowLeft":
          e.preventDefault();
          seek(reader.getTime() - SEEK_STEP_MS);
          break;
        case "ArrowRight":
          e.preventDefault();
          seek(reader.getTime() + SEEK_STEP_MS);
          break;
        case "ArrowUp":
          e.preventDefault();
          changeSpeed(1);
          break;
        case "ArrowDown":
          e.preventDefault();
          changeSpeed(-1);
          break;
        case "Escape":
          if (reader.gameState) setShowRoomView((prev) => !prev);
          break;
        case "NumpadAdd":
        case "NumpadSubtract":
          rendererRef.current?.onKeyDown?.(e);
          break;
        default: {
          const zoom = /^Digit([1-7])$/.exec(e.code)?.[1];
          const renderer = rendererRef.current;
          if (zoom && renderer) saveZoom(renderer.setZoom(canvas.width / 2, canvas.height / 2, ZOOM_VALUES[zoom]));
        }
      }
    };
    const onWheel = (e) => {
      const renderer = rendererRef.current;
      if (renderer) saveZoom(renderer.onWheel(e));
    };
    const onContextMenu = (e) => e.preventDefault();
    window.addEventListener("keydown", onKeyDown);
    canvas.addEventListener("wheel", onWheel);
    canvas.addEventListener("contextmenu", onContextMenu);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("contextmenu", onContextMenu);
    };
  }, [togglePlay, seek, changeSpeed, saveZoom]);

  const timeAtPointer = (e) => {
    const rect = timebarRef.current.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    return { fraction, ms: fraction * (readerRef.current?.length() ?? 0), x: e.clientX - rect.left };
  };
  const onTimebarClick = (e) => seek(timeAtPointer(e).ms);
  const onTimebarMove = (e) => {
    const tooltip = tooltipRef.current;
    if (!tooltip) return;
    const { ms, x } = timeAtPointer(e);
    tooltip.textContent = formatReplayTime(ms);
    tooltip.style.left = `${x - tooltip.offsetWidth / 2}px`;
  };

  const goalMarkers = useMemo(() => {
    const total = replay.totalFrames;
    if (!total) return [];
    return replay.goalMarkers.map(({ teamId, frameNo }, i) => ({
      key: i,
      className: `marker k${teamId}`,
      left: `${(frameNo / total) * 100}%`,
    }));
  }, [replay]);

  if (error) return <ReplayError message={error} onClose={leave} />;

  return (
    <div tabIndex={-1} className="game-view replayer" style={{ "--chat-opacity": `${player.chat.opacity}` }}>
      <div className="gameplay-section">
        <div className="game-state-view" style={{ visibility: gameStarted ? "visible" : "hidden" }}>
          <div className="bar-container" style={{ pointerEvents: "none" }}>
            <GameStateGUI roomRef={roomRef} />
          </div>
          <GameCanvas canvasRef={canvasRef} />
        </div>
      </div>

      <div className="top-section" style={{ zIndex: showRoomView ? 2 : 0 }}>
        {showRoomView ? (
          <RoomHeader
            roomRef={roomRef}
            roomName={roomName}
            stadiumName={stadiumName}
            isAdmin={false}
            teamsLocked={teamsLocked}
            gameStarted={gameStarted}
            timeLimit={timeLimit}
            scoreLimit={scoreLimit}
            setTimeLimit={noop}
            setScoreLimit={noop}
            handleRec={noop}
            handleLink={noop}
            handleLeave={leave}
            handleStadiumPick={noop}
            players={players}
            setPopup={noop}
          />
        ) : null}
      </div>

      <div tabIndex={-1} className="bottom-section" style={{ zIndex: 2, width: "50vw" }}>
        <ChatBox
          session={session}
          onChatSubmit={noop}
          chatInputRef={chatInputRef}
          height={player.chat.height}
          chat={player.chat}
          setPlayerField={setPlayerField}
          roomRef={roomRef}
        />
        <div className="bottom-spacer" />
      </div>

      <div className="buttons" style={{ zIndex: 2 }}>
        <button data-hook="menu" disabled={!gameStarted} onClick={() => setShowRoomView((prev) => !prev)}>
          <i className="icon-menu" />{t("Menu")}<span className="tooltip">{t("Toggle room view")} [Escape]</span>
        </button>
      </div>

      <div className="replay-controls-view" style={{ zIndex: 3 }}>
        <button data-hook="reset" onClick={restart}>
          <i className="icon-to-start" /><span className="tooltip">{t("Restart")}</span>
        </button>
        <button data-hook="play" onClick={togglePlay}>
          <i className={playing ? "icon-pause" : "icon-play"} /><span className="tooltip">{playing ? t("Pause") : t("Play")} [Space]</span>
        </button>
        <button data-hook="spddn" onClick={() => changeSpeed(-1)} disabled={speedIndex === 0}>
          -<span className="tooltip">{t("Slower")} [Down]</span>
        </button>
        <div data-hook="spd">{SPEEDS[speedIndex]}x</div>
        <button data-hook="spdup" onClick={() => changeSpeed(1)} disabled={speedIndex === SPEEDS.length - 1}>
          +<span className="tooltip">{t("Faster")} [Up]</span>
        </button>
        <div data-hook="time">{timeText}</div>
        <div className="timebar" data-hook="timebar" ref={timebarRef} onClick={onTimebarClick} onMouseMove={onTimebarMove}>
          <div className="barbg">
            <div className="bar" data-hook="progbar" ref={progressRef} />
          </div>
          {goalMarkers.map(({ key, className, left }) => (
            <div key={key} className={className} style={{ left }} />
          ))}
          <div className="timetooltip" data-hook="timetooltip" ref={tooltipRef} />
        </div>
        <button data-hook="leave" onClick={leave}>
          <i className="icon-logout" />{t("Leave")}
        </button>
      </div>
    </div>
  );
}
