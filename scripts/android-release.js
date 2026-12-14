// Builds the signed release APK (see android/app/build.gradle for where the signing key is looked up)
// and copies it to ../node-haxball-client-out/node-haxball-client-android.apk, the name the
// release manifest points Android's in-app updater to. Run it with `npm run android:release`.
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const androidDir = path.join(root, "android");
const isWindows = process.platform === "win32";

const gradlew = path.join(androidDir, isWindows ? "gradlew.bat" : "gradlew");
// Full path: on Windows cmd may not look for gradlew.bat in the current folder.
execSync(`"${gradlew}" assembleRelease`, { cwd: androidDir, stdio: "inherit" });

const apk = path.join(androidDir, "app/build/outputs/apk/release/app-release.apk");
if (!fs.existsSync(apk)) {
  console.error("No signed APK was built (app-release.apk). Is the signing key set up? See android/app/build.gradle.");
  process.exit(1);
}
const outDir = path.join(root, "../node-haxball-client-out");
fs.mkdirSync(outDir, { recursive: true });
const target = path.join(outDir, "node-haxball-client-android.apk");
fs.copyFileSync(apk, target);
console.log(`Signed APK: ${target}`);
