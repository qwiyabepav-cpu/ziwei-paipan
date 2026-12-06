#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${ROOT_DIR}"

DIST_DIR="${ROOT_DIR}/dist-releases"
mkdir -p "${DIST_DIR}"

log() {
  printf '[release-local] %s\n' "$*"
}

fail() {
  printf '[release-local] ERROR: %s\n' "$*" >&2
  exit 1
}

log "1/3 Building offline static Next.js bundle (./out/)..."
node scripts/build-tauri-web.mjs

log "2/3 Cross-compiling Windows x64 binaries (cargo-xwin)..."
if ! command -v cargo-xwin >/dev/null 2>&1; then
  fail "cargo-xwin is required for local Windows cross-compilation (install with: cargo install cargo-xwin)"
fi
if ! rustup target list --installed | grep -qx 'x86_64-pc-windows-msvc'; then
  log "Installing Rust target x86_64-pc-windows-msvc..."
  rustup target add x86_64-pc-windows-msvc
fi

if command -v makensis >/dev/null 2>&1; then
  npx tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis
else
  log "WARNING: makensis not found; skipping NSIS installer bundle and building portable EXE only."
  npx tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc --no-bundle
fi

WIN_RELEASE_DIR="${ROOT_DIR}/src-tauri/target/x86_64-pc-windows-msvc/release"
PORTABLE_EXE="${WIN_RELEASE_DIR}/ziwei-paipan.exe"
if [[ ! -f "${PORTABLE_EXE}" ]]; then
  PORTABLE_EXE="$(find "${WIN_RELEASE_DIR}" -maxdepth 1 -type f -name '*.exe' | head -n 1 || true)"
fi
if [[ -n "${PORTABLE_EXE}" && -f "${PORTABLE_EXE}" ]]; then
  cp -f "${PORTABLE_EXE}" "${DIST_DIR}/ziwei-paipan-windows-x64-portable.exe"
  log "Saved portable EXE -> dist-releases/ziwei-paipan-windows-x64-portable.exe"
else
  fail "No Windows portable .exe found in ${WIN_RELEASE_DIR}"
fi

NSIS_DIR="${WIN_RELEASE_DIR}/bundle/nsis"
if [[ -d "${NSIS_DIR}" ]]; then
  while IFS= read -r setup_exe; do
    cp -f "${setup_exe}" "${DIST_DIR}/ziwei-paipan-windows-x64-setup.exe"
    log "Saved NSIS setup EXE -> dist-releases/ziwei-paipan-windows-x64-setup.exe"
  done < <(find "${NSIS_DIR}" -maxdepth 1 -type f -name '*.exe')
fi

log "3/3 Building signed Android arm64 APK..."
if [[ -z "${ANDROID_HOME:-}" && -d "${HOME}/Android/Sdk" ]]; then
  export ANDROID_HOME="${HOME}/Android/Sdk"
fi
[[ -n "${ANDROID_HOME:-}" ]] || fail "ANDROID_HOME is not set"

if [[ -z "${NDK_HOME:-}" && -d "${ANDROID_HOME}/ndk" ]]; then
  LATEST_NDK="$(ls -1 "${ANDROID_HOME}/ndk" | sort -V | tail -n 1 || true)"
  if [[ -n "${LATEST_NDK}" ]]; then
    export NDK_HOME="${ANDROID_HOME}/ndk/${LATEST_NDK}"
  fi
fi
[[ -n "${NDK_HOME:-}" ]] || fail "NDK_HOME is not set and no NDK found under ${ANDROID_HOME}/ndk"

if ! rustup target list --installed | grep -qx 'aarch64-linux-android'; then
  log "Installing Rust target aarch64-linux-android..."
  rustup target add aarch64-linux-android
fi

if [[ ! -d "${ROOT_DIR}/src-tauri/gen/android" ]]; then
  npx tauri android init
fi

if [[ -z "${ZIWEI_KEYSTORE_PATH:-}" ]]; then
  KEYSTORE_DIR="${HOME}/.config/ziwei-paipan"
  mkdir -p "${KEYSTORE_DIR}"
  LOCAL_KEYSTORE="${KEYSTORE_DIR}/android-release.keystore"
  export ZIWEI_KEYSTORE_PATH="${LOCAL_KEYSTORE}"
  export ZIWEI_KEYSTORE_PASSWORD="${ZIWEI_KEYSTORE_PASSWORD:-ziwei-local-release}"
  export ZIWEI_KEY_ALIAS="${ZIWEI_KEY_ALIAS:-ziwei}"
  export ZIWEI_KEY_PASSWORD="${ZIWEI_KEY_PASSWORD:-ziwei-local-release}"

  if [[ ! -f "${LOCAL_KEYSTORE}" ]]; then
    command -v keytool >/dev/null 2>&1 || fail "keytool (JDK) is required to create release keystore"
    log "Generating local Android release keystore at ${LOCAL_KEYSTORE}..."
    keytool -genkeypair -v \
      -keystore "${LOCAL_KEYSTORE}" \
      -storepass "${ZIWEI_KEYSTORE_PASSWORD}" \
      -alias "${ZIWEI_KEY_ALIAS}" \
      -keypass "${ZIWEI_KEY_PASSWORD}" \
      -keyalg RSA -keysize 2048 -validity 10000 \
      -dname "CN=Ziwei Paipan Local, OU=Personal, O=Ziwei, L=Local, S=Local, C=CN"
    chmod 600 "${LOCAL_KEYSTORE}"
  fi
fi

node scripts/patch-android-project.mjs
npx tauri android build --apk --target aarch64

APK_SOURCE="$(find "${ROOT_DIR}/src-tauri/gen/android/app/build/outputs/apk" -type f -name '*release*.apk' | head -n 1 || true)"
if [[ -z "${APK_SOURCE}" ]]; then
  APK_SOURCE="$(find "${ROOT_DIR}/src-tauri/gen/android/app/build/outputs/apk" -type f -name '*.apk' | head -n 1 || true)"
fi
[[ -n "${APK_SOURCE}" ]] || fail "No Android APK produced under src-tauri/gen/android/app/build/outputs/apk"

cp -f "${APK_SOURCE}" "${DIST_DIR}/ziwei-paipan-android-arm64.apk"
log "Saved Android APK -> dist-releases/ziwei-paipan-android-arm64.apk"

log "All release artifacts ready in ${DIST_DIR}:"
ls -lh "${DIST_DIR}"
