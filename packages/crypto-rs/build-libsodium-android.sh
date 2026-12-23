#!/usr/bin/env bash
# Plan B for VEXTRO: build libsodium for Android ABIs from source and stage
# static libraries where build-android.sh can pick them up via SODIUM_LIB_DIR.
#
# Usage:
#   ANDROID_NDK_HOME=/path/to/ndk LIBSODIUM_SRC=/path/to/libsodium \
#     ./build-libsodium-android.sh
#
# LIBSODIUM_SRC must be an unpacked libsodium release tarball (it contains
# dist-build/android-*.sh). Output:
#   vendor/libsodium/arm64-v8a/lib/libsodium.a
#   vendor/libsodium/x86_64/lib/libsodium.a
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VENDOR_DIR="${ROOT_DIR}/vendor/libsodium"

: "${ANDROID_NDK_HOME:?Set ANDROID_NDK_HOME to your Android NDK directory}"
: "${LIBSODIUM_SRC:?Set LIBSODIUM_SRC to an unpacked libsodium source tree}"
export ANDROID_NDK_HOME

# abi -> dist-build script suffix
declare -A DIST_BUILD=(
  [arm64-v8a]="android-armv8-a.sh"
  [x86_64]="android-x86_64.sh"
)

for abi in "${!DIST_BUILD[@]}"; do
  echo "==> Building libsodium for ${abi}"
  (cd "${LIBSODIUM_SRC}" && "./dist-build/${DIST_BUILD[${abi}]}")

  # dist-build installs into libsodium-android-<arch>/ inside the source tree;
  # locate the static library instead of hard-coding the exact prefix name.
  lib="$(find "${LIBSODIUM_SRC}" -path "*libsodium-android-*/lib/libsodium.a" \
           -newer "${LIBSODIUM_SRC}/configure" 2>/dev/null | head -n 1)"
  if [ -z "${lib}" ]; then
    echo "libsodium.a for ${abi} not found under ${LIBSODIUM_SRC}" >&2
    exit 1
  fi

  mkdir -p "${VENDOR_DIR}/${abi}/lib"
  cp "${lib}" "${VENDOR_DIR}/${abi}/lib/libsodium.a"
  echo "    staged ${VENDOR_DIR}/${abi}/lib/libsodium.a"
done

echo "Done. build-android.sh will use these via SODIUM_LIB_DIR (static)."
