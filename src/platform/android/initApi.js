// Creates window.API on Android. On desktop main.js does this with Node's "ws" WebSocket.
import initAPI from "node-haxball/src/api.js";
import JSON5 from "json5";
import * as pako from "pako";
import { NativeWebSocket, nativeFetch } from "./haxNet.js";
import { installDownloadHandler } from "./downloads.js";

export function initNativeAPI() {
  const w = window;
  installDownloadHandler();
  const API = initAPI({
    RTCPeerConnection: w.RTCPeerConnection,
    RTCIceCandidate: w.RTCIceCandidate,
    RTCSessionDescription: w.RTCSessionDescription,
    fetch: nativeFetch,
    WebSocket: NativeWebSocket,
    crypto: w.crypto,
    setTimeout: w.setTimeout.bind(w),
    clearTimeout: w.clearTimeout.bind(w),
    setInterval: w.setInterval.bind(w),
    clearInterval: w.clearInterval.bind(w),
    requestAnimationFrame: w.requestAnimationFrame.bind(w),
    cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
    performance: w.performance,
    console: w.console,
    JSON5,
    pako,
  }, {
    // Lets node-haxball pass Haxball's Origin header to the WebSocket constructor.
    proxy: { WebSocketChangeOriginAllowed: true },
  });
  w.API = API;
  API.Impl.Core.Team.blue.name = "Blue";
  API.Impl.Core.Team.red.name = "Red";
  API.Impl.Core.Team.spec.name = "Spectators";
  return API;
}
