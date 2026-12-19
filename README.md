# Velix

Local-first PDF workbench built with **Tauri v2**, **React**, **WebGL2**, **PDFium**, **Tantivy**, and **Loro CRDT**.

## License

Licensed under the [Apache License, Version 2.0](./LICENSE).

## Prerequisites

- Rust (stable toolchain)
- Node.js 22+ and `pnpm`
- Python 3.10+ (stdlib only for `scripts/fetch-pdfium.py`)
- Linux only: `libwebkit2gtk-4.1-dev`, `libappindicator3-dev`, `librsvg2-dev`, `patchelf`

## Quick Start

```bash
# 1. Fetch PDFium for your current platform (linux-x64/arm64, mac-arm64/x64, win-x64/arm64)
python3 scripts/fetch-pdfium.py --print-sha256

# 2. Install frontend dependencies
pnpm install

# 3. Run checks and tests
cargo test -p velix-core
pnpm test
```

## Build

```bash
pnpm tauri build
```

Release artifacts are produced per platform via `.github/workflows/release.yml` on `v*` tags or manual `workflow_dispatch`.

## Data Directories & Environment Variables

By default, Velix stores its local database, CRDT logs, and search index at:

| OS | Default Path |
| --- | --- |
| Linux | `$XDG_DATA_HOME/velix` or `~/.local/share/velix` |
| macOS | `$XDG_DATA_HOME/velix` or `~/Library/Application Support/velix` |
| Windows | `%LOCALAPPDATA%\velix`, `%APPDATA%\velix`, or `%USERPROFILE%\AppData\Local\velix` |

Supported environment overrides:

- `VELIX_DATA_DIR`: Overrides the data directory on all platforms.
- `VELIX_PDFIUM_PATH`: Points `scripts/fetch-pdfium.py` and the runtime to a pre-existing `libpdfium` shared library.
