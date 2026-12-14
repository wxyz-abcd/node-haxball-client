// WebSocket and fetch for node-haxball on Android, backed by the native HaxNet plugin
// (android/app/src/main/java/com/nodehaxball/client/HaxNetPlugin.java).
// The WebView's own WebSocket always sends the app's origin, which Haxball refuses, and its
// fetch is subject to CORS; the native side has neither limit.
import { registerPlugin } from "@capacitor/core";

let HaxNet = registerPlugin("HaxNet");

// Replaces the native plugin with an object that has the same methods (used by the tests).
export function setHaxNetImplementation(implementation) {
  HaxNet = implementation;
  listenersReady = null;
}

export function bytesToBase64(bytes) {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export function base64ToBytes(base64) {
  const binary = atob(base64 || "");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function toBytes(data) {
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return null;
}

// ---- WebSocket ----

const sockets = new Map();
let nextSocketId = 1;
let listenersReady = null;

function ensureListeners() {
  if (!listenersReady) {
    listenersReady = Promise.all([
      HaxNet.addListener("wsOpen", (e) => sockets.get(e.id)?._handleOpen(e)),
      HaxNet.addListener("wsMessage", (e) => sockets.get(e.id)?._handleMessage(e)),
      HaxNet.addListener("wsError", (e) => sockets.get(e.id)?._handleError(e)),
      HaxNet.addListener("wsClose", (e) => sockets.get(e.id)?._handleClose(e)),
    ]);
  }
  return listenersReady;
}

// Browser-like WebSocket. Also takes the third argument of the "ws" package ({ headers }),
// which node-haxball uses to send Haxball's Origin.
export class NativeWebSocket extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  constructor(url, protocols, options) {
    super();
    this.url = String(url);
    this.readyState = NativeWebSocket.CONNECTING;
    this.protocol = "";
    this.extensions = "";
    this.binaryType = "blob";
    this.bufferedAmount = 0;
    this.onopen = null;
    this.onmessage = null;
    this.onerror = null;
    this.onclose = null;
    this._id = nextSocketId++;
    sockets.set(this._id, this);
    const protocolList = protocols == null ? [] : Array.isArray(protocols) ? protocols : [protocols];
    const headers = { ...(options?.headers ?? {}) };
    ensureListeners()
      .then(() => HaxNet.wsConnect({ id: this._id, url: this.url, protocols: protocolList, headers }))
      .catch((err) => {
        this._handleError({ message: err?.message ?? String(err) });
        this._handleClose({ code: 1006, reason: "", wasClean: false });
      });
  }

  get CONNECTING() { return NativeWebSocket.CONNECTING; }
  get OPEN() { return NativeWebSocket.OPEN; }
  get CLOSING() { return NativeWebSocket.CLOSING; }
  get CLOSED() { return NativeWebSocket.CLOSED; }

  _emit(type, event) {
    this[`on${type}`]?.call(this, event);
    this.dispatchEvent(event);
  }

  _handleOpen(e) {
    if (this.readyState !== NativeWebSocket.CONNECTING) return;
    this.readyState = NativeWebSocket.OPEN;
    this.protocol = e.protocol || "";
    this._emit("open", new Event("open"));
  }

  _handleMessage(e) {
    if (this.readyState !== NativeWebSocket.OPEN) return;
    let data;
    if (e.text != null) data = e.text;
    else {
      const bytes = base64ToBytes(e.data);
      data = this.binaryType === "arraybuffer" ? bytes.buffer : new Blob([bytes]);
    }
    this._emit("message", new MessageEvent("message", { data }));
  }

  _handleError() {
    if (this.readyState === NativeWebSocket.CLOSED) return;
    this._emit("error", new Event("error"));
  }

  _handleClose(e) {
    if (this.readyState === NativeWebSocket.CLOSED) return;
    this.readyState = NativeWebSocket.CLOSED;
    sockets.delete(this._id);
    const event = new Event("close");
    Object.assign(event, { code: e.code ?? 1006, reason: e.reason ?? "", wasClean: !!e.wasClean });
    this._emit("close", event);
  }

  send(data) {
    if (this.readyState === NativeWebSocket.CONNECTING) {
      throw new DOMException("Failed to execute 'send' on 'WebSocket': Still in CONNECTING state.", "InvalidStateError");
    }
    if (this.readyState !== NativeWebSocket.OPEN) return;
    const message = { id: this._id };
    const bytes = toBytes(data);
    if (bytes) message.data = bytesToBase64(bytes);
    else message.text = String(data);
    HaxNet.wsSend(message).catch(() => {});
  }

  close(code, reason) {
    if (this.readyState === NativeWebSocket.CLOSING || this.readyState === NativeWebSocket.CLOSED) return;
    this.readyState = NativeWebSocket.CLOSING;
    HaxNet.wsClose({ id: this._id, code: code ?? 1000, reason: reason ?? "" }).catch(() => {});
  }
}

// ---- fetch ----

const NULL_BODY_STATUSES = new Set([101, 103, 204, 205, 304]);

function headersToObject(headers) {
  if (!headers) return {};
  if (typeof headers.forEach === "function" && !Array.isArray(headers)) {
    const result = {};
    headers.forEach((value, key) => { result[key] = value; });
    return result;
  }
  if (Array.isArray(headers)) return Object.fromEntries(headers);
  return { ...headers };
}

async function bodyToBase64(body) {
  if (body == null) return null;
  if (typeof body === "string") return bytesToBase64(new TextEncoder().encode(body));
  if (body instanceof URLSearchParams) return bytesToBase64(new TextEncoder().encode(body.toString()));
  if (body instanceof Blob) return bytesToBase64(new Uint8Array(await body.arrayBuffer()));
  const bytes = toBytes(body);
  if (bytes) return bytesToBase64(bytes);
  throw new TypeError("Unsupported request body");
}

export async function nativeFetch(input, init = {}) {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const headers = headersToObject(init.headers);
  if (init.body instanceof URLSearchParams && !Object.keys(headers).some((h) => h.toLowerCase() === "content-type")) {
    headers["Content-Type"] = "application/x-www-form-urlencoded;charset=UTF-8";
  }
  const result = await HaxNet.http({
    url,
    method: init.method || "GET",
    headers,
    body: await bodyToBase64(init.body),
  });
  const body = NULL_BODY_STATUSES.has(result.status) ? null : base64ToBytes(result.body);
  return new Response(body, { status: result.status, headers: result.headers || {} });
}

// ---- captcha ----

// Opens www.haxball.com/headlesstoken in a native WebView and resolves with the token
// (a client token for roomId, a host token without it). Rejects with "cancelled" if closed.
export async function solveCaptcha(roomId = null) {
  const { text } = await HaxNet.captcha(roomId ? { roomId } : {});
  try {
    const token = JSON.parse(text)?.data?.token;
    if (token) return token;
  } catch {
    // the host token page answers with text, not JSON
  }
  const first = text.indexOf('"');
  const last = text.lastIndexOf('"');
  if (first >= 0 && last > first) return text.substring(first + 1, last);
  throw new Error(`No token in the captcha response: ${text.slice(0, 200)}`);
}
