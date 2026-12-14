import { t } from "../../i18n/index.js";

const sessions = new WeakMap();
const MAX_CHAT_ROWS = 200;

// A session owns room callbacks and chat history, independently of React's lifetime.
export function getRoomSession(room, API, { extrapolation, showControls = true } = {}) {
  if (sessions.has(room)) return sessions.get(room);

  let rows = [];
  const listeners = new Set();
  const eventListeners = new Set();
  const addRow = (row) => {
    rows = [...rows, row].slice(-MAX_CHAT_ROWS);
    listeners.forEach((listener) => listener());
  };
  const notice = (content) => addRow({ type: 0, content, className: "notice" });
  if (showControls) [
    t("Controls:"),
    t("Move: WASD or Arrows"),
    t("Kick: X, Space, Ctrl"),
    t("View: Numbers 1 to 7"),
    t("Extrapolation set to {value} msec", { value: extrapolation ?? 0 }),
  ].forEach(notice);
  const withActor = (message, byId) => {
    const actor = room.getPlayer(byId);
    return actor ? t("{message} by {name}", { message, name: actor.name }) : message;
  };
  const playerName = (id) => room.getPlayer(id)?.name ?? t("Player {id}", { id });
  const teamNotice = (id, teamId, byId) => {
    if (id == null || teamId == null) return;
    // The sandbox API wrapper has no Impl, so fall back to the global API (and then to the id).
    const teamById = API?.Impl?.Core?.Team?.byId ?? globalThis.API?.Impl?.Core?.Team?.byId;
    const name = teamById?.[teamId]?.name;
    const teamName = name ? t(name) : t("team {id}", { id: teamId });
    notice(withActor(t("{player} was moved to {team}", { player: playerName(id), team: teamName }), byId));
  };
  const handlers = {
    onAfterPlayerChat: (id, message) => {
      const player = room.getPlayer(id);
      if (player) addRow({ type: 0, content: `${player.name}: ${message}` });
    },
    onAfterAnnouncement: (content, color, font) => addRow({ type: 1, content, color, font }),
    onAfterPlayerJoin: (player) => notice(t("{player} has joined", { player: player.name })),
    onAfterPlayerLeave: (player, reason, isBanned, byId) => {
      if (reason == null) {
        notice(t("{player} has left", { player: player.name }));
      } else {
        const message = isBanned ? t("{player} was banned", { player: player.name }) : t("{player} was kicked", { player: player.name });
        notice(withActor(message, byId) + (reason ? ` (${reason})` : ""));
      }
    },
    onAfterPlayerAdminChange: (id, admin, byId) => notice(withActor(
      admin ? t("{player} was given admin rights", { player: playerName(id) }) : t("{player}'s admin rights were taken away", { player: playerName(id) }), byId
    )),
    onAfterPlayerTeamChange: teamNotice,
    onAfterAutoTeams: (id1, team1, id2, team2, byId) => {
      teamNotice(id1, team1, byId);
      teamNotice(id2, team2, byId);
    },
    onAfterStadiumChange: (stadium, byId) => notice(withActor(t("Stadium changed to \"{name}\"", { name: stadium.name }), byId)),
    onAfterTeamsLockChange: (locked, byId) => notice(withActor(locked ? t("Teams were locked") : t("Teams were unlocked"), byId)),
    onAfterGamePauseChange: (paused, byId) => notice(withActor(paused ? t("Game paused") : t("Game resumed"), byId)),
    onAfterGameStart: (byId) => notice(withActor(t("Game started"), byId)),
    onAfterGameStop: (byId) => notice(withActor(t("Game stopped"), byId)),
    onAfterScoreLimitChange: (value, byId) => notice(withActor(t("Score limit set to {value}", { value }), byId)),
    onAfterTimeLimitChange: (value, byId) => notice(withActor(t("Time limit set to {value}", { value }), byId)),
    onAfterTeamGoal: () => {},
    onAfterPlayerBallKick: () => {},
  };

  for (const [event, handler] of Object.entries(handlers)) {
    room[event] = (...args) => {
      handler(...args);
      eventListeners.forEach((subscriber) => subscriber[event]?.(...args));
    };
  }

  const session = {
    addRow,
    notice,
    clear: () => {
      rows = [];
      listeners.forEach((listener) => listener());
    },
    getSnapshot: () => rows,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    subscribeEvents: (subscriber) => {
      eventListeners.add(subscriber);
      return () => eventListeners.delete(subscriber);
    },
  };
  sessions.set(room, session);
  return session;
}
