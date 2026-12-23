#!/usr/bin/env bash
# Build the Rust crypto facade for Android and stage .so files into the
# Expo module's jniLibs.
#
# libsodium: sodiumoxide bundles a libsodium snapshot and builds it from
# source by default, using the NDK clang that cargo-ndk configures. If that
# fails on your machine, run ./build-libsodium-android.sh once (plan B);
# this script then picks up vendor/libsodium/<abi>/lib/libsodium.a via
# SODIUM_LIB_DIR and links it statically.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
JNI_DIR="${ROOT_DIR}/../../apps/mobile/modules/vextro-crypto/android/src/main/jniLibs"

command -v cargo >/dev/null
command -v cargo-ndk >/dev/null || {
  echo "cargo-ndk is required: cargo install cargo-ndk" >&2
  exit 1
}

mkdir -p "${JNI_DIR}"
rm -rf "${JNI_DIR}/arm64-v8a" "${JNI_DIR}/x86_64"

# Build each ABI separately: SODIUM_LIB_DIR points at one directory, so a
# single invocation with two targets cannot use per-ABI prebuilt libsodium.
for abi in arm64-v8a x86_64; do
  vendor_lib="${ROOT_DIR}/vendor/libsodium/${abi}/lib"
  if [ -f "${vendor_lib}/libsodium.a" ]; then
    echo "==> ${abi}: using prebuilt libsodium from ${vendor_lib}"
    SODIUM_LIB_DIR="${vendor_lib}" cargo ndk -t "${abi}" -o "${JNI_DIR}" build --release
  else
    echo "==> ${abi}: sodiumoxide bundled libsodium"
    cargo ndk -t "${abi}" -o "${JNI_DIR}" build --release
  fi
  test -f "${JNI_DIR}/${abi}/libvextro_crypto_rs.so"
done

echo "Built Android libraries in ${JNI_DIR}"
