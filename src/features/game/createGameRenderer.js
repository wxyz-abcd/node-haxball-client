import defaultRenderer from './renderer.js';
import grass from '../../assets/images/grass.png';
import concrete from '../../assets/images/concrete.png';
import concrete2 from '../../assets/images/concrete2.png';
import typing from '../../assets/images/typing.png';
import { loadImage } from "../../utils/loadImage.js";
import { resolveAvatarUrl } from "../avatar/avatarStore.js";
import { getDiscColor, getDiscTexture, getPlayerAvatarUrl } from "../plugins/clientPlugins.js";

// Player renderer settings copied onto every new renderer (rooms and replays).
const RENDERER_OPTIONS = ["webGPU", "discLineWidth", "generalLineWidth", "resolutionScale", "showTeamColors", "showAvatars", "showChatIndicators", "showFPS", "showInputLag", "showNetGraph", "targetFPS", "displayMode", "resolution", "playerAvatarTexturePath"];

// Builds the default renderer with the player's settings and zoom applied.
// It is not initialized: hand it to room.setRenderer(), or set .room and call initialize().
// Resolves to null if isCancelled() turns true while the images load.
export async function createGameRenderer(API, canvas, settings, { isCancelled, ...params } = {}) {
  const imgs = await Promise.all([grass, concrete, concrete2, typing].map(loadImage));
  if (isCancelled?.()) return null;
  const rendererObj = new defaultRenderer(API, {
    canvas,
    paintGame: true,
    images: { grass: imgs[0], concrete: imgs[1], concrete2: imgs[2], typing: imgs[3] },
    ...params,
  });
  for (const option of RENDERER_OPTIONS) rendererObj[option] = settings[option];
  // The settings keep a reference to the stored avatar; the renderer needs a URL it can load.
  rendererObj.playerAvatarTexturePath = await resolveAvatarUrl(settings.playerAvatarTexturePath);
  if (isCancelled?.()) return null;
  // Pictures that client plugins give to other players (app.setPlayerAvatar).
  rendererObj.playerAvatarProvider = getPlayerAvatarUrl;
  // Colors that client plugins give to discs on this screen only (app.setDiscColor).
  rendererObj.discColorProvider = getDiscColor;
  rendererObj.discTextureProvider = getDiscTexture;
  rendererObj.setZoom(canvas.width / 2, canvas.height / 2, settings.zoomCoeff);
  return rendererObj;
}
