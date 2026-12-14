import React, { useState } from 'react';
import { usePlayerData } from '../../hooks/usePlayerData';
import haxballImage from '../../assets/images/haxball.png';
import { useNavigate } from "react-router-dom";
import { t, useT } from "../../i18n/index.js";
export default function NameForm() {
  useT();
  const { player, setPlayerField } = usePlayerData();
  const [name, setName] = useState(player.name || '');
  const navigate = useNavigate();

  const handleSubmit = e => {
    e.preventDefault();
    setPlayerField('name', name);
    navigate("/RoomList")
  };

  return (
    <div className="choose-nickname-view">
      <img src={haxballImage}></img>
      <div className="dialog">
        <h1>{t("Choose nickname")}</h1>
        <div className="label-input">
          <label>{t("Nick:")}</label>
          <input
            data-hook="input"
            type="text"
            maxLength="25"
            value={name}
            onChange={e => setName(e.target.value)}
          />
        </div>
        <button data-hook="ok" onClick={handleSubmit}>{t("Ok")}</button>
      </div>
    </div>
  );
}
