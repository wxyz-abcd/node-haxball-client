import AdminPopup from "./popups/AdminPopup";
import React, { useRef, useState } from "react";

// Team of the player list an element is in: 1 red, 2 blue, 0 spectators, null outside the lists.
function teamAt(element) {
  const list = element?.closest?.(".player-list-view");
  if (!list) return null;
  if (list.classList.contains("t-red")) return 1;
  if (list.classList.contains("t-blue")) return 2;
  if (list.classList.contains("t-spec")) return 0;
  return null;
}

const LONG_PRESS_MS = 350; // touch: holding a player this long picks it up to drag it
const MOVE_TOLERANCE = 10; // px a finger may move and still count as a tap or a hold

// Mouse: right click opens the player's menu; admins drag players to another team (HTML drag and drop).
// Touch, where neither exists: a tap opens the menu; admins hold a player, then drag it.
function PlayerListView({ players, teamId, teamClass, joinLabel, showReset, isAdmin, gameStarted, teamsLocked, room, showPopup }) {
  const teamPlayers = players.filter(p => p.team.id === teamId);
  const touchRef = useRef(null); // { id, pointerId, x, y, timer, moved, held }
  const [dragging, setDragging] = useState(null); // { id, name, x, y } while a finger drags a player
  // Last pointer was a finger: native drag and drop goes off, or Android would start it on a long touch
  // and take the touch away from ours.
  const [touchMode, setTouchMode] = useState(false);

  const openMenu = (playerId) => {
    const clickedPlayer = room.getPlayer(playerId)
    showPopup({component: AdminPopup, props: {room: room, player: room.currentPlayer, clickedPlayer: clickedPlayer, showPopup: showPopup}})
  }

  const dragStart = (e, playerId) => {
    e.dataTransfer.setData('movePlayer', playerId)
  }

  const dropped = (e) => {
    const playerId = e.dataTransfer.getData('movePlayer')
    const team = teamAt(e.target)
    if (playerId !== "" && team != null) room.setPlayerTeam(Number(playerId), team)
  }

  const handleContextMenu = (e, playerId) => {
    e.preventDefault()
    // A long touch also sends contextmenu: on touch screens holding a player drags it instead.
    if (touchRef.current) return
    openMenu(playerId)
  }

  const onPointerDown = (e, player) => {
    setTouchMode(e.pointerType !== "mouse");
    if (e.pointerType === "mouse") return;
    const touch = { id: player.id, pointerId: e.pointerId, x: e.clientX, y: e.clientY, moved: false, held: false, timer: null };
    if (isAdmin) {
      e.currentTarget.setPointerCapture(e.pointerId);
      touch.timer = setTimeout(() => {
        touch.held = true;
        if (!touch.moved) setDragging({ id: player.id, name: player.name, x: touch.x, y: touch.y });
      }, LONG_PRESS_MS);
    }
    touchRef.current = touch;
  }

  const onPointerMove = (e) => {
    const touch = touchRef.current;
    if (!touch || e.pointerId !== touch.pointerId) return;
    if (dragging) {
      setDragging((d) => d && { ...d, x: e.clientX, y: e.clientY });
    } else if (Math.hypot(e.clientX - touch.x, e.clientY - touch.y) > MOVE_TOLERANCE) {
      touch.moved = true; // scrolling or a swipe: neither a tap nor a hold
    }
  }

  const endTouch = (e, cancelled) => {
    const touch = touchRef.current;
    if (!touch || e.pointerId !== touch.pointerId) return;
    clearTimeout(touch.timer);
    // Cleared a moment later, so the contextmenu that a long touch sends finds it.
    setTimeout(() => { if (touchRef.current === touch) touchRef.current = null; }, 0);
    if (dragging) {
      setDragging(null);
      const team = cancelled ? null : teamAt(document.elementFromPoint(e.clientX, e.clientY));
      if (team != null && team !== teamId) room.setPlayerTeam(touch.id, team);
    } else if (!cancelled && !touch.moved && !touch.held) {
      openMenu(touch.id); // a quick tap (a hold that did not drag does nothing)
    }
  }

  return (
    <div className={`player-list-view ${teamClass}`}>
      <div className="buttons">
        <button
          data-hook="join-btn"
          disabled={gameStarted || teamsLocked}
          onClick={() => room.changeTeam(teamId)}
        >
          {joinLabel}
        </button>
        {showReset && (
          <button
            data-hook="reset-btn"
            hidden={!isAdmin}
            disabled={gameStarted || !isAdmin}
            onClick={() => room.resetTeam(teamId)}
          />
        )}
      </div>
      <div className="list thin-scrollbar" data-hook="list" onDragOver={(e) => e.preventDefault()} onDrop={dropped}>
        {teamPlayers.map((p) => (
          <div
            key={p.id}
            onContextMenu={(e)=>handleContextMenu(e, p.id)}
            onDragStart={(e)=>dragStart(e,p.id)}
            onPointerDown={(e) => onPointerDown(e, p)}
            onPointerMove={onPointerMove}
            onPointerUp={(e) => endTouch(e, false)}
            onPointerCancel={(e) => endTouch(e, true)}
            className={`player-list-item${p.isAdmin ? ' admin' : ''}${isAdmin ? ' movable' : ''}${dragging?.id === p.id ? ' picked' : ''}`}
            draggable={isAdmin && !touchMode}
          >
            <div data-hook="flag" className={`flagico f-${p.flag}`}></div>
            <div data-hook="name">{p.name}</div>
            <div data-hook="ping">{p.ping}</div>
          </div>
        ))}
      </div>
      {dragging && (
        <div className="player-drag-ghost" style={{ left: dragging.x, top: dragging.y }}>{dragging.name}</div>
      )}
    </div>
  );
}

export default React.memo(PlayerListView);
