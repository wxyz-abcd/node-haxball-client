import { useState, useRef, useEffect, useMemo, memo, useCallback } from "react";
import PerfectScrollbar from "perfect-scrollbar";
import { getRooms } from "./rooms.service.js";
import { useNavigate } from "react-router-dom";
import SettingsPopup from "../../components/SettingsPopup.jsx";
import Popup from "../../components/Popup.jsx";
import InputDialog from "../../components/InputDialog.jsx";
import ConfirmDialog from "../../components/ConfirmDialog.jsx";
import { usePlayerData } from "../../hooks/usePlayerData.jsx";
import { setPendingReplay } from "../replay/replayStore.js";
import { DISTANCE_LIMITS, defaultDescending, filterAndSortRooms } from "./roomListView.js";
import PluginButtons from "../plugins/PluginButtons.jsx";
import { emit as emitClientEvent } from "../plugins/clientPlugins.js";
import { t, useT } from "../../i18n/index.js";

const RoomListItem = memo(({ room, isSelected, onClick, onDoubleClick }) => {
  useT();
  const flagClass = "flagico " + "f-" + room.data.flag;
  const click = useCallback(()=>onClick(room.id), [onClick, room.id]);
  const doubleClick = useCallback(()=>onDoubleClick(room.id), [onDoubleClick, room.id]);

  return (
    <tr
      onClick={click}
      onDoubleClick={doubleClick}
      className={isSelected ? "selected" : ""}
    >
      <td>
        <span data-hook="name">{room.data.name}</span>
      </td>
      <td data-hook="players">
        {room.data.players}/{room.data.maxPlayers}
      </td>
      <td data-hook="pass">{room.data.password ? t("Yes") : t("No")}</td>
      <td>
        <div data-hook="flag" className={flagClass}></div>
        <span data-hook="distance">{Math.round(room.dist)}km</span>
      </td>
    </tr>
  );
});

function RoomList() {
  useT();
  const { player, setPlayerField } = usePlayerData();
  const [rooms, setRooms] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const containerRef = useRef(null);
  const psRef = useRef(null);
  const [roomSelected, setRoomSelected] = useState(null);
  const [popupComponent, setPopupComponent] = useState(null);
  const [popupProps, setPopupProps] = useState({});
  const navigate = useNavigate();
  //const join = useCallback((roomId) => navigate(`/JoinRoom/${roomId}`), [navigate]);
  const closePopup = useCallback(()=>{
    setPopupComponent(null);
    setPopupProps({});
  }, []);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  /** Opens the InputDialog popup with a promise-based API */
  const promptUser = useCallback((dialogProps) => {
    return new Promise((resolve) => {
      setPopupProps({
        ...dialogProps,
        onSubmit: (value) => {
          setPopupComponent(null);
          setPopupProps({});
          resolve(value);
        },
        onCancel: () => {
          setPopupComponent(null);
          setPopupProps({});
          resolve(null);
        },
      });
      setPopupComponent(() => InputDialog);
    });
  }, []);

  const handleSearchChange = useCallback((e) => setSearchTerm(e.target.value), []);

  const listView = player.roomList;
  const filteredRooms = useMemo(
    () => filterAndSortRooms(rooms, { ...listView, search: searchTerm }),
    [rooms, searchTerm, listView]
  );
  // Clicking a column header sorts by it; clicking it again reverses the order.
  const sortBy = useCallback((column) => {
    const sameColumn = listView.sortBy === column;
    setPlayerField("roomList", {
      ...listView,
      sortBy: column,
      descending: sameColumn ? !listView.descending : defaultDescending(column),
    });
  }, [listView, setPlayerField]);
  const handleMaxDistanceChange = useCallback(
    (e) => setPlayerField("roomList", { ...listView, maxDistance: Number(e.target.value) }),
    [listView, setPlayerField]
  );
  const sortableHeader = (column, label) => (
    <td
      className={`sortable${listView.sortBy === column ? " sorted" : ""}`}
      onClick={() => sortBy(column)}
    >
      {label}
      {listView.sortBy === column && <span className="sort-arrow">{listView.descending ? "▼" : "▲"}</span>}
    </td>
  );

  const handleRowClick = useCallback((roomId) => setRoomSelected(roomId), [setRoomSelected]);

  const handleRowDoubleClick = useCallback(async (roomId) => {
    const room = rooms.find(r => r.id === roomId);
    if (room?.data?.password) {
      const password = await promptUser({
        title: t("Password required"),
        message: t("This room requires a password:"),
        placeholder: t("Enter password…"),
        inputType: "password",
        submitText: t("Join"),
      });
      if (password === null) return;
      navigate(`/JoinRoom/${roomId}`, { state: { password } });
    } else {
      navigate(`/JoinRoom/${roomId}`);
    }
  }, [navigate, rooms, promptUser]);

  const handleJoinClick = useCallback(async () => {
    const room = rooms.find(r => r.id === roomSelected);
    if (room?.data?.password) {
      const password = await promptUser({
        title: t("Password required"),
        message: t("This room requires a password:"),
        placeholder: t("Enter password…"),
        inputType: "password",
        submitText: t("Join"),
      });
      if (password === null) return;
      navigate(`/JoinRoom/${roomSelected}`, { state: { password } });
    } else {
      navigate(`/JoinRoom/${roomSelected}`);
    }
  }, [navigate, roomSelected, rooms, promptUser]);

  const handleJoinHidden = useCallback(async () => {
    const input = await promptUser({
      title: t("Join hidden room"),
      message: t("Enter the room link or ID:"),
      placeholder: "https://www.haxball.com/play?c=… or ID",
      submitText: t("Next"),
    });
    if (!input) return;
    const trimmed = input.trim();
    const idMatch = trimmed.match(/\?c=([^&]+)/);
    const passwordMatch = trimmed.match(/&p=([^&]+)/);
    const roomId = idMatch ? idMatch[1] : trimmed;
    if (!roomId) return;
    
    let password = null;
    if (passwordMatch && passwordMatch.length > 0 &&passwordMatch[1]) {
      password = await promptUser({
        title: t("Room password"),
        message: t("Enter password below.\nLeave empty if none."),
        placeholder: t("Password"),
        inputType: "password",
        submitText: t("Join"),
      });
    }

    navigate(`/JoinRoom/${roomId}`, { state: { password: password || null } });
  }, [navigate, promptUser]);

  const showCreateRoom = useCallback(() => navigate("/CreateRoom"), [navigate]);
  const handleSettings = useCallback(() => {
    setPopupProps({});
    setPopupComponent(()=>SettingsPopup);
  }, []);
  const refresh = useCallback(() => {
    setRooms([]);
    if (player.geo) {
      getRooms(player.geo).then((data) => {
        if (isMountedRef.current) {
          setRooms(data);
          emitClientEvent("roomListLoaded", { rooms: data });
        }
      });
    }
  }, [player.geo]);
  const goToNameForm = useCallback(() => navigate('/'), [navigate]);
  const [replayError, setReplayError] = useState(null);
  const closeReplayError = useCallback(() => setReplayError(null), []);
  const openReplay = useCallback(async (e) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = ""; // lets the same file be picked again
    if (!file) return;
    try {
      const data = new Uint8Array(await file.arrayBuffer());
      window.API.Replay.readAll(data); // throws on files that are not version 3 replays
      setPendingReplay(file.name, data);
      navigate("/Replay");
    } catch (err) {
      if (isMountedRef.current) setReplayError(t("\"{file}\" is not a valid .hbr2 replay ({error}).", { file: file.name, error: err?.message ?? err }));
    }
  }, [navigate]);
  const goToSandbox = useCallback(() => navigate('/CreateSandbox'), [navigate]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (roomSelected && !filteredRooms.some((r) => r.id === roomSelected)) {
      setRoomSelected(null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredRooms]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const ps = new PerfectScrollbar(container);
    psRef.current = ps;

    return () => {
      psRef.current = null;
      if (ps) {
        ps.destroy();
      }
    };
  }, []);
  
  useEffect(() => {
    psRef.current?.update();
  }, [filteredRooms]);

  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = 0;
    }
    psRef.current?.update();
  }, [searchTerm, listView]);

  useEffect(() => {
    if (!player.geo) {
      window.API.Utils.getGeo().then(geo => {
        setPlayerField('geo', geo);
      });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="container flexRow">
      <div className="flexCol flexGrow">
        <div className="roomlist-view">
          <Popup
            PopupComponent={popupComponent}
            popupComponentProps={popupProps}
            closePopup={closePopup}
          />
          {replayError && (
            <ConfirmDialog
              title={t("Can't open replay")}
              message={replayError}
              buttons={[{ label: t("Ok"), onClick: closeReplayError }]}
              onDismiss={closeReplayError}
            />
          )}
          <div className="dialog">
            <div>
              <h1>{t("Room list")}</h1>
              <div className="room-search">
                <input
                  type="text"
                  placeholder={t("Search room...")}
                  value={searchTerm}
                  onChange={handleSearchChange}
                />
                <select
                  value={listView.maxDistance}
                  onChange={handleMaxDistanceChange}
                  title={t("Maximum distance")}
                >
                  {DISTANCE_LIMITS.map((km) => (
                    <option key={km} value={km}>{km ? t("Up to {km} km", { km }) : t("Any distance")}</option>
                  ))}
                </select>
              </div>
            </div>
            <p>{t("Tip: Join rooms near you to reduce lag.")}</p>
            <div className="splitter">
              <div className="list">
                <table className="header">
                  <colgroup>
                    <col></col>
                    <col></col>
                    <col></col>
                    <col></col>
                  </colgroup>
                  <thead>
                    <tr>
                      {sortableHeader("name", t("Name"))}
                      {sortableHeader("players", t("Players"))}
                      {sortableHeader("pass", t("Pass"))}
                      {sortableHeader("distance", t("Distance"))}
                    </tr>
                  </thead>
                </table>
                <div className="separator"></div>
                <div
                  ref={containerRef}
                  className="content"
                  data-hook="listscroll"
                >
                  <table>
                    <colgroup>
                      <col></col>
                      <col></col>
                      <col></col>
                      <col></col>
                    </colgroup>
                    <tbody data-hook="list">
                      {filteredRooms.length === 0 && rooms.length > 0 ? (
                        <tr>
                          <td colSpan={4} data-hook="no-results">
                            {t("No rooms match the search or the distance filter.")}
                          </td>
                        </tr>
                      ) : (
                        filteredRooms.map((room) => (
                          <RoomListItem
                            key={room.id}
                            room={room}
                            isSelected={roomSelected === room.id}
                            onClick={handleRowClick}
                            onDoubleClick={handleRowDoubleClick}
                          />
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="buttons">
                <button data-hook="refresh" onClick={refresh}>
                  <i className="icon-cw"></i>
                  <div>{t("Refresh")}</div>
                </button>
                <button
                  data-hook="join"
                  onClick={handleJoinClick}
                  disabled={!roomSelected}
                >
                  <i className="icon-login"></i>
                  <div>{t("Join Room")}</div>
                </button>
                <button
                  data-hook="join-hidden"
                  onClick={handleJoinHidden}
                >
                  <i className="icon-login"></i>
                  <div>{t("Link Join")}</div>
                </button>
                <button data-hook="create" onClick={showCreateRoom}>
                  <i className="icon-plus"></i>
                  <div>{t("Create Room")}</div>
                </button>
                <PluginButtons place="roomList" />
                <div className="spacer"></div>
                <button
                  onClick={goToSandbox}
                  data-hook="sandbox"
                >
                  <div>{t("Sandbox")}</div>
                </button>
                <div className="file-btn">
                  <label htmlFor="replayfile">
                    <i className="icon-play"></i>
                    <div>{t("Replays")}</div>
                  </label>
                  <input
                    id="replayfile"
                    type="file"
                    accept=".hbr2"
                    data-hook="replayfile"
                    onChange={openReplay}
                  ></input>
                </div>
                <button onClick={handleSettings} data-hook="settings">
                  <i className="icon-cog"></i>
                  <div>{t("Settings")}</div>
                </button>
                <button onClick={goToNameForm} data-hook="changenick">
                  <i className="icon-cw"></i>
                  <div>{t("Change Nick")}</div>
                </button>
              </div>
            </div>
            <p>{/* count all players of rooms */}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default RoomList;
