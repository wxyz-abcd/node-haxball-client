import { Routes, Route } from "react-router-dom";
import { useEffect } from "react";
import NameForm from "./features/player-data/nameForm";
import RoomList from "./features/rooms/RoomList";
import CreateRoom from "./features/rooms/CreateRoom";
import JoinRoom from "./features/rooms/JoinRoom";
import CreateSandbox from "./features/rooms/CreateSandbox";
import ReplayPlayer from "./features/replay/ReplayPlayer";
import { usePlayerData } from "./hooks/usePlayerData";
import { languageLoaders } from "./utils/languageLoaders";
import { useWindowSettings } from "./hooks/useWindowSettings";
import { setLanguage } from "./i18n/index.js";
import ClientPluginsHost from "./features/plugins/ClientPluginsHost.jsx";
import UpdateNotice from "./features/update/UpdateNotice.jsx";

function App() {
  const { player } = usePlayerData();
  useWindowSettings();
  useEffect(() => setLanguage(player?.language), [player?.language]);
useEffect(() => {
  const API = window.API;
  if (!API || !player?.language) return;

  const load = languageLoaders[player.language];
  if (!load) {
    languageLoaders.english().then((mod) => {
      API.Language.current = mod.default ?? mod;
    });
    return;
  }

  let mounted = true;
  load()
    .then((mod) => {
      if (!mounted) return;
      API.Language.current = new mod.default(API);
    })
    .catch((err) => console.error("Failed to load language:", err));

  return () => {
    mounted = false;
  };
}, [player?.language]);

  return (
    <>
    <ClientPluginsHost />
    <UpdateNotice />
    <Routes>
      <Route path="/" element={<NameForm />} />
      <Route path="/RoomList" element={<RoomList />} />
      <Route path="/CreateRoom" element={<CreateRoom />} />
      <Route path="/JoinRoom/:id" element={<JoinRoom />} />
      <Route path="/CreateSandbox" element={<CreateSandbox />} />
      <Route path="/Replay" element={<ReplayPlayer />} />
    </Routes>
    </>
  );
}

export default App;
