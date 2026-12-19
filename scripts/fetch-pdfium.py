#!/usr/bin/env python3
"""Fetch the latest stable PDFium binary from bblanchon/pdfium-binaries.

Uses Python 3 stdlib only. Downloads into $TMPDIR (never hardcoded /tmp/),
verifies/prints SHA256, and extracts libpdfium into src-tauri/resources/pdfium/.
Respects VELIX_PDFIUM_PATH if already pointing to a local library file.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import shutil
import sys
import tarfile
import tempfile
import urllib.request
import zipfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DEST_DIR = REPO_ROOT / "src-tauri" / "resources" / "pdfium"
GITHUB_API_LATEST = "https://api.github.com/repos/bblanchon/pdfium-binaries/releases/latest"

TARGET_ASSETS: dict[str, tuple[str, str]] = {
    "linux-x64": ("pdfium-linux-x64.tgz", "libpdfium.so"),
    "linux-arm64": ("pdfium-linux-arm64.tgz", "libpdfium.so"),
    "mac-arm64": ("pdfium-mac-arm64.tgz", "libpdfium.dylib"),
    "mac-x64": ("pdfium-mac-x64.tgz", "libpdfium.dylib"),
    "win-x64": ("pdfium-win-x64.zip", "pdfium.dll"),
    "win-arm64": ("pdfium-win-arm64.zip", "pdfium.dll"),
}


def detect_asset(target_override: str | None = None) -> tuple[str, str]:
    if target_override:
        key = target_override.strip().lower()
        if key not in TARGET_ASSETS:
            supported = ", ".join(sorted(TARGET_ASSETS))
            raise RuntimeError(f"Unsupported --target '{target_override}'. Supported: {supported}")
        return TARGET_ASSETS[key]

    system = platform.system().lower()
    machine = platform.machine().lower()
    if system == "linux" and machine in ("x86_64", "amd64"):
        return TARGET_ASSETS["linux-x64"]
    if system == "linux" and machine in ("arm64", "aarch64"):
        return TARGET_ASSETS["linux-arm64"]
    if system == "darwin" and machine in ("arm64", "aarch64"):
        return TARGET_ASSETS["mac-arm64"]
    if system == "darwin" and machine in ("x86_64", "amd64"):
        return TARGET_ASSETS["mac-x64"]
    if system == "windows" and machine in ("x86_64", "amd64"):
        return TARGET_ASSETS["win-x64"]
    if system == "windows" and machine in ("arm64", "aarch64"):
        return TARGET_ASSETS["win-arm64"]
    raise RuntimeError(f"Unsupported platform: {system}/{machine}")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch_latest_asset_url(asset_name: str) -> str:
    req = urllib.request.Request(
        GITHUB_API_LATEST,
        headers={"Accept": "application/vnd.github+json", "User-Agent": "velix-fetch-pdfium"},
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    for asset in data.get("assets", []):
        if asset.get("name") == asset_name:
            return asset["browser_download_url"]
    raise RuntimeError(f"Asset {asset_name} not found in latest release {data.get('tag_name')}")


def download_file(url: str, dest: Path) -> None:
    req = urllib.request.Request(url, headers={"User-Agent": "velix-fetch-pdfium"})
    with urllib.request.urlopen(req, timeout=120) as resp, dest.open("wb") as out:
        shutil.copyfileobj(resp, out)


def extract_library(archive_path: Path, lib_name: str, dest_dir: Path) -> Path:
    dest_dir.mkdir(parents=True, exist_ok=True)
    out_path = dest_dir / lib_name
    if archive_path.suffix == ".tgz" or archive_path.name.endswith(".tar.gz"):
        with tarfile.open(archive_path, "r:gz") as tf:
            member = None
            for m in tf.getmembers():
                if Path(m.name).name == lib_name and ("lib/" in m.name or "bin/" in m.name or m.name == lib_name):
                    member = m
                    break
            if member is None:
                raise RuntimeError(f"{lib_name} not found in {archive_path}")
            src = tf.extractfile(member)
            if src is None:
                raise RuntimeError(f"Unable to extract {member.name}")
            with out_path.open("wb") as dst:
                shutil.copyfileobj(src, dst)
    elif archive_path.suffix == ".zip":
        with zipfile.ZipFile(archive_path, "r") as zf:
            target = None
            for name in zf.namelist():
                if Path(name).name == lib_name:
                    target = name
                    break
            if target is None:
                raise RuntimeError(f"{lib_name} not found in {archive_path}")
            with zf.open(target) as src, out_path.open("wb") as dst:
                shutil.copyfileobj(src, dst)
    else:
        raise RuntimeError(f"Unsupported archive format: {archive_path}")
    return out_path


def main() -> int:
    parser = argparse.ArgumentParser(description="Fetch PDFium shared library for Velix.")
    parser.add_argument("--dest", type=Path, default=DEFAULT_DEST_DIR, help="Destination directory")
    parser.add_argument("--target", type=str, default=None, help="Override target (linux-x64, linux-arm64, mac-arm64, mac-x64, win-x64, win-arm64)")
    parser.add_argument("--dry-run-detect", action="store_true", help="Print detected asset and library name without downloading")
    parser.add_argument("--print-sha256", action="store_true", help="Print SHA256 of extracted library")
    args = parser.parse_args()

    if args.dry_run_detect:
        asset_name, lib_name = detect_asset(args.target)
        print(f"{asset_name} -> {lib_name}")
        return 0

    env_path = os.environ.get("VELIX_PDFIUM_PATH")
    if env_path:
        src_path = Path(env_path).expanduser().resolve()
        if not src_path.is_file():
            print(f"VELIX_PDFIUM_PATH does not exist: {src_path}", file=sys.stderr)
            return 1
        args.dest.mkdir(parents=True, exist_ok=True)
        out_path = args.dest / src_path.name
        if src_path != out_path.resolve():
            shutil.copy2(src_path, out_path)
        digest = sha256_file(out_path)
        print(f"Copied from VELIX_PDFIUM_PATH: {out_path}")
        if args.print_sha256:
            print(f"sha256: {digest}")
        return 0

    asset_name, lib_name = detect_asset(args.target)
    out_path = args.dest / lib_name
    url = fetch_latest_asset_url(asset_name)
    with tempfile.TemporaryDirectory(prefix="velix-pdfium-") as tmpdir:
        archive_path = Path(tmpdir) / asset_name
        print(f"Downloading {url} -> {archive_path}")
        download_file(url, archive_path)
        archive_sha = sha256_file(archive_path)
        print(f"Archive SHA256: {archive_sha}")
        extract_library(archive_path, lib_name, args.dest)

    lib_sha = sha256_file(out_path)
    print(f"Extracted: {out_path}")
    if args.print_sha256:
        print(f"sha256: {lib_sha}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
