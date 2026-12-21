# Koma — Manga, Comics & Light Novels

Koma is a local-first desktop and web reader for manga, comics (`.cbz`, `.zip`, `.cbr`, `.rar`, `.pdf`, image folders), and light novels (`.epub`, `.txt`, `.md`).

## Crash & Error Codes

When Koma hits an error or crash, it displays a code like `KOMA-1001` and writes the full timestamped entry to `crash.log`.

### Where to Find `crash.log` (Windows Desktop)

- Press `Win + R` and check `%AppData%\koma-reader\crash.log` or `%AppData%\Koma\crash.log`
  (or open **Settings → Data → Open Storage Folder** inside Koma).
- Koma writes `[BOOT]` and `[STEP]` lines to `crash.log` on every launch so you can always see the exact last step even if the app closes silently.

Each line in `crash.log` looks like:

```text
[2026-12-21T17:30:00.000Z] [KOMA-1001] render-process-gone: reason=oom exitCode=0
```

---

### 1000s — App, Window & Memory Errors

| Code | Meaning | Cause | What to do |
| --- | --- | --- | --- |
| `KOMA-1001` | Out of memory (`oom`) | The renderer ran out of RAM while indexing a huge folder, decoding giant images, or opening a very large archive. | Reload Koma. Check if a huge archive (> 500 MB) or broken cover is in your watched folder; remove or move it and restart. On relaunch, Koma automatically skips the series that interrupted startup (`KOMA-2001`). |
| `KOMA-1002` | Renderer crashed (`crashed`) | Chromium's renderer process crashed abruptly (corrupt file, native/WASM abort, or GPU driver issue). | Reload Koma. Check the previous lines in `crash.log` to see which series or file triggered it. Update GPU drivers or try disabling hardware acceleration if it repeats. |
| `KOMA-1003` | Renderer terminated unexpectedly | The renderer process exited with a non-clean status (`killed`, `launch-failed`, `integrity-failure`, etc.), often caused by OS memory killer or antivirus software. | Reload Koma. If it happens immediately on launch, check if antivirus/Windows Defender quarantined part of Koma and reinstall the latest build. |
| `KOMA-1004` | Window became unresponsive | The main window stopped responding for several seconds, usually while unpacking a large archive or scanning a very large folder. | Wait a few seconds for heavy indexing to finish. If it stays frozen, close and relaunch Koma and check `crash.log` for nearby `KOMA-20xx` or `KOMA-30xx` entries. |
| `KOMA-1005` | Background helper process stopped | An Electron helper child process (GPU, Network, or Utility) exited unexpectedly. | Restart Koma if rendering looks glitchy. If `type=GPU` appears repeatedly in `crash.log`, update your graphics driver. |
| `KOMA-1006` | Main process uncaught exception | An unhandled JavaScript error occurred inside the desktop main process. | Copy the stack trace line from `crash.log` and report it as a GitHub issue with your Koma version. |
| `KOMA-1007` | Main process unhandled rejection | An async promise failed without a handler inside the desktop main process. | Copy the line from `crash.log` and report it as a GitHub issue with your Koma version. |
| `KOMA-1008` | Interface runtime error | A React render error or uncaught error/promise rejection happened in the app UI. | Click **Reload Koma** on the error screen. If it repeats immediately, check `crash.log` for the stack trace and include it in a bug report. |
| `KOMA-1009` | Previous launch closed unexpectedly | The previous launch closed silently (native crash, GPU driver abort, or force-close) before startup finished, so no JS error dialog could run at the time. | Click **Start Safe Mode** on the recovery popup to pause automatic folder scanning and disable GPU acceleration. Check the shown **Last step** and `crash.log` to identify the exact file or series. |

---

### 2000s — Watched Folders & Indexing

| Code | Meaning | Cause | What to do |
| --- | --- | --- | --- |
| `KOMA-2001` | Launch indexing interrupted | The previous launch closed or crashed while indexing a specific series. Koma auto-skipped that series on this launch so the app can start safely. | Check the named series folder for corrupt archives, oversized EPUBs (> 64 MB), or huge cover images. Once fixed, click **Scan Now** in Settings → Folders to retry it. |
| `KOMA-2002` | Watched folder scan failed | Scanning one or more watched folders threw an error (e.g., disconnected drive, missing permissions, or network share error). | Make sure the folder drive is connected and readable, then click **Scan Now**. |
| `KOMA-2003` | Watched series indexing failed | Koma could not index one series subfolder, so it skipped it and continued scanning the rest of your library. | Inspect the series named in `crash.log` for unreadable/corrupt archives or unusual filenames. |
| `KOMA-2004` | Watched folder monitor error | Windows/OS live file watching (`fs.watch`) failed or disconnected (common on external drives, cloud folders, or network mounts). | Startup scanning and manual **Scan Now** still work normally. Re-add the folder if the drive path changed. |
| `KOMA-2005` | Watched file path outside allowed folder | Koma blocked an attempt to read a file path that is outside your configured watched folders (safety guard). | Re-add the parent manga folder under **Settings → Folders** and run **Scan Now** so chapter paths refresh. |
| `KOMA-2006` | Folder scanner worker crashed | Koma's isolated background folder scanner hit a native OS/filesystem error (e.g., Windows access violation, corrupt directory entry, or cloud placeholder) on a specific folder. Koma stayed open instead of closing. | Check the folder name and exit code in `crash.log`. Koma automatically pauses scanning that folder so startup stays healthy; once fixed, click **Retry Folder Next Time** on the popup or inspect the folder for bad/cloud-only files. |

---

### 3000s — File & Archive Reading

| Code | Meaning | Cause | What to do |
| --- | --- | --- | --- |
| `KOMA-3001` | Archive exceeds safe memory limit | A single archive is larger than Koma's safety cap (`256 MB` single IPC read or `1.5 GB` chunked read) and was blocked to prevent crashing. | Split the anthology/volume into smaller chapter archives (`.cbz`) or a folder of loose images. |
| `KOMA-3002` | CBZ cover preview failed | Reading the cover image or `ComicInfo.xml` from a `.cbz` archive's ZIP central directory failed (corrupt header, ZIP64, or unsupported compression). | Koma falls back to a placeholder cover and keeps the series usable. Re-zip the archive if you want its embedded cover. |
| `KOMA-3003` | Watched file read error | Reading bytes from a watched file failed (file moved, deleted, locked by another app, or bad disk sector). | Verify the file still exists and isn't currently downloading or locked by a sync client, then retry opening the chapter. |
| `KOMA-3004` | Chapter load or extraction failed | Unpacking or rendering a chapter when opening it in the reader failed (corrupt `.cbz`/`.cbr`/`.pdf`/`.epub` or unsupported compression). | Test opening the archive in 7-Zip or another viewer. Re-save as a standard `.cbz` or `.epub` if corrupted. |
| `KOMA-3005` | Manual file import failed | Importing files picked manually or dropped into Koma failed. | Verify the file format is supported (`.cbz`, `.zip`, `.cbr`, `.rar`, `.pdf`, `.epub`, `.txt`, `.md`, or images) and is not corrupted. |

---

### 4000s — Local Library & Storage

| Code | Meaning | Cause | What to do |
| --- | --- | --- | --- |
| `KOMA-4001` | Failed to save library data | Saving a series to local IndexedDB failed (low disk space, browser storage quota full, or database locked). | Free up disk space or clear unused imported data in **Settings → Data → Storage Explorer**. |
| `KOMA-4002` | Failed to load saved library | Koma could not read saved library metadata from IndexedDB on startup. | Export/keep a backup JSON from **Settings → Data** when possible, and check `crash.log` if this repeats. |
| `KOMA-4003` | Saved chapter media unavailable | A previously imported chapter's stored images/text could not be found in IndexedDB. | Re-import the missing chapter or rescan your watched folder to relink it. |

---

### 5000s — Desktop Auto-Updater

| Code | Meaning | Cause | What to do |
| --- | --- | --- | --- |
| `KOMA-5001` | Desktop auto-updater error | Checking or downloading a release from GitHub failed (offline, rate limit, private repo 404, or blocked network). | Check your internet connection and verify the GitHub repository releases are accessible, or download the latest installer directly from GitHub Releases. |

---

## Reporting a Crash

When opening an issue on GitHub, include:
1. The **crash code** (e.g., `KOMA-1001`)
2. The **last 10–20 lines** of `%AppData%\Koma\crash.log`
3. Your Koma version and the type of files in your watched folder (`.cbz`, `.cbr`, `.pdf`, `.epub`, or image folders)
