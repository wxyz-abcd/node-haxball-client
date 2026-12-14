// Android's WebView ignores downloads (<a download href="blob:...">), which is how the app and the
// plugins save files (replays, clips, stadiums). This sends them to FilesPlugin.java, which saves
// them in Download/Node Haxball Client and shows where.
import { registerPlugin } from "@capacitor/core";
import { bytesToBase64 } from "./haxNet.js";
import { t } from "../../i18n/index.js";

const Files = registerPlugin("Files");

// Saves bytes (Uint8Array, ArrayBuffer or Blob) as fileName; resolves with where it went.
export async function saveToDownloads(fileName, data, mimeType = "application/octet-stream") {
  const blob = data instanceof Blob ? data : new Blob([data]);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const { location } = await Files.saveToDownloads({
    fileName,
    mimeType: blob.type || mimeType,
    data: bytesToBase64(bytes),
    notice: t("Saved: {location}"), // shown by Android once it knows the location
  });
  return location;
}

// Every <a download> click, also from plugin code that knows nothing about Android.
export function installDownloadHandler() {
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (!this.hasAttribute("download") || !/^(blob|data):/.test(this.href)) return click.call(this);
    const fileName = this.getAttribute("download") || "download";
    // Fetched right away: callers often revoke the blob: URL just after clicking.
    fetch(this.href)
      .then((response) => response.blob())
      .then((blob) => saveToDownloads(fileName, blob))
      .catch((e) => console.error(`Could not save ${fileName}`, e));
  };
}
