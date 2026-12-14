// Haxball's own captcha flow, as haxball.com/play does it: the server answers with the sitekey of a
// Google reCAPTCHA v2, and the solved reCAPTCHA ("rcr") is exchanged for a token.
//  - Creating a room: api/host gives a room token, used as the `token` of Room.create.
//  - Joining a room that requires the captcha: api/client gives a client token for that room.
// (haxball.com/headlesstoken uses Cloudflare Turnstile instead, which rejects NW.js.)

export const HAXBALL_API = "https://www.haxball.com/rs/api/";

// Page on www.haxball.com where the reCAPTCHA is drawn: Google only accepts it on Haxball's domain.
export const CAPTCHA_PAGE = "https://www.haxball.com/headlesstoken";

// Where players get a host token by hand (in a normal browser), e.g. for /token.
export const HEADLESS_TOKEN_URL = CAPTCHA_PAGE;

// A room without a working token has no id: node-haxball's room.link is then ".../play?c=null".
export function isRealRoomLink(link) {
  if (!link) return false;
  const match = /[?&]c=([^&#]*)/.exec(link);
  return !!match && !["", "null", "undefined"].includes(match[1]);
}

// node-haxball's `room.token = x` disconnects the room from Haxball and reconnects it 20 seconds
// later with the new token; the link comes back after that (if the token is good).
export const ROOM_TOKEN_RECONNECT_MS = 20000;

/**
 * Gives a host room a new token, after checking it with Haxball (Utils.generateRoomId registers it
 * for a moment and answers with a refreshed token, or fails if Haxball does not accept it).
 * Rejects when the token is not accepted; the room is left as it was.
 * @returns {Promise<{ roomId: string, newToken: string }>} the room's id (its link) and the token it now uses.
 */
export async function applyRoomToken(room, token, utils = globalThis.window?.API?.Utils) {
  let result;
  try {
    result = await utils.generateRoomId({ token });
  } catch {
    result = null;
  }
  if (!result?.newToken) throw new Error("token rejected");
  room.token = result.newToken;
  return { roomId: result.roomId, newToken: result.newToken };
}

// The link Haxball gives a room id, as node-haxball's room.link builds it.
export function roomLinkFor(roomId, hasPassword) {
  return `https://www.haxball.com/play?c=${roomId}${hasPassword ? "&p=1" : ""}`;
}

function requestBody(roomId, rcr) {
  const params = new URLSearchParams();
  if (roomId != null) params.set("room", roomId);
  else params.set("token", "");
  params.set("rcr", rcr ?? "");
  return params.toString();
}

/**
 * Asks Haxball for a token. Without `rcr` this tells whether a captcha is needed and which sitekey.
 * @param {{ roomId?: string|null, rcr?: string, fetchFn?: typeof fetch }} options
 *   roomId: the room to join, or null/undefined to create a room.
 * @returns {Promise<{ token: string } | { sitekey: string }>}
 */
export async function requestToken({ roomId = null, rcr = "", fetchFn = globalThis.fetch } = {}) {
  const response = await fetchFn(HAXBALL_API + (roomId != null ? "client" : "host"), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: requestBody(roomId, rcr),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const json = await response.json();
  const data = json?.data ?? json;
  if (data?.action === "connect" && data.token) return { token: data.token };
  if (data?.action === "recaptcha" && data.sitekey) return { sitekey: data.sitekey };
  throw new Error(`Unexpected answer: ${JSON.stringify(json).slice(0, 120)}`);
}
