#!/usr/bin/env bash
# Install an isolated Node 24 runtime without replacing the VPS's existing Node.
set -euo pipefail
if [ "${EUID}" -ne 0 ]; then echo 'Run with sudo.' >&2; exit 1; fi
target=/opt/osp-chat-runtime
if [ -x "$target/bin/node" ]; then
  "$target/bin/node" -e 'if(Number(process.versions.node.split(".")[0])!==24)throw Error("This directory contains a different Node version")'
  "$target/bin/node" --version
  exit 0
fi
if [ -e "$target" ]; then echo "$target already exists without a usable Node runtime. Inspect it before continuing." >&2; exit 1; fi
case "$(uname -m)" in x86_64) arch=x64;; aarch64|arm64) arch=arm64;; *) echo 'Use an x64 or arm64 Linux VPS.' >&2; exit 1;; esac
for cmd in curl tar xz sha256sum; do command -v "$cmd" >/dev/null || { echo "Install $cmd first." >&2; exit 1; }; done
temp=$(mktemp -d /opt/osp-chat-node.XXXXXX)
trap 'rm -rf -- "$temp"' EXIT
curl --fail --silent --show-error --proto '=https' --tlsv1.2 https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt -o "$temp/SHASUMS256.txt"
entry=$(awk -v arch="$arch" '$2 ~ ("^node-v24\\.[0-9]+\\.[0-9]+-linux-" arch "\\.tar\\.xz$") {print; exit}' "$temp/SHASUMS256.txt")
if [ -z "$entry" ]; then echo 'No matching official Node 24 build found.' >&2; exit 1; fi
filename=${entry##* }
curl --fail --silent --show-error --proto '=https' --tlsv1.2 "https://nodejs.org/dist/latest-v24.x/$filename" -o "$temp/$filename"
(cd "$temp" && printf '%s\n' "$entry" | sha256sum --check -)
mkdir "$temp/runtime"
tar -xJf "$temp/$filename" -C "$temp/runtime" --strip-components=1
"$temp/runtime/bin/node" --version
mv "$temp/runtime" "$target"
chmod -R go-w "$target"
echo 'Node 24 installed only for messaging in /opt/osp-chat-runtime.'
