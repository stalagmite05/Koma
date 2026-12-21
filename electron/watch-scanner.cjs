const fs = require('fs');
const path = require('path');

const ARCHIVE_BOOK_EXTS = new Set(['.cbz', '.zip', '.cbr', '.rar', '.pdf', '.epub', '.txt', '.md', '.markdown']);
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.jpe', '.jfif', '.png', '.webp', '.avif', '.bmp', '.gif']);
const TEMP_DOWNLOAD_EXTS = new Set(['.crdownload', '.part', '.tmp', '.download', '.!ut']);
const SKIPPED_WATCH_DIRS = new Set([
  '__macosx',
  'node_modules',
  'appdata',
  '$recycle.bin',
  'system volume information',
  'windows',
  'program files',
  'program files (x86)',
  'programdata',
]);
const SKIPPED_HIDDEN_RE = /^\.(git|svn|hg|vscode|idea|DS_Store|Trash|stfolder|stversions|sync|thumbnails|_)/i;
const COVER_IMAGE_STEM_RE = /^(cover|folder|poster|thumb|thumbnail)$/i;
const ZIP_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const CHUNK_SIZE = 2000;

function normalizePathForCompare(p) {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function cleanStem(filename) {
  const base = path.basename(filename);
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  return stem.replace(/[_-]+/g, ' ').trim() || base;
}

function isCoverStem(filename) {
  const base = path.basename(filename);
  const dot = base.lastIndexOf('.');
  const stem = (dot > 0 ? base.slice(0, dot) : base).trim();
  return COVER_IMAGE_STEM_RE.test(stem);
}

function send(msg) {
  if (process.parentPort) {
    process.parentPort.postMessage(msg);
  }
}

async function runScan(payload) {
  const folders = Array.isArray(payload?.folders) ? payload.folders : [];
  const maxFiles = typeof payload?.maxFiles === 'number' && payload.maxFiles > 0 ? payload.maxFiles : 100000;
  const skippedSet = new Set(
    (Array.isArray(payload?.skippedSubdirs) ? payload.skippedSubdirs : []).map((p) =>
      normalizePathForCompare(p)
    )
  );

  const startedAt = Date.now();
  let totalFiles = 0;
  let scannedCount = 0;
  let lastProgressAt = 0;
  let hitCap = false;
  let batch = [];

  const flushBatch = () => {
    if (batch.length > 0) {
      send({ type: 'chunk', files: batch });
      batch = [];
    }
  };

  const reportProgress = (op, targetPath, depth, force = false) => {
    const now = Date.now();
    if (!force && now - lastProgressAt < 250) return;
    lastProgressAt = now;
    send({ type: 'progress', op, path: targetPath, depth, count: totalFiles });
  };

  for (const rootDir of folders) {
    if (typeof rootDir !== 'string' || !rootDir) continue;
    const resolvedRoot = path.resolve(rootDir);
    if (skippedSet.has(normalizePathForCompare(resolvedRoot))) continue;

    let rootExists = false;
    try {
      const rootStat = await fs.promises.lstat(resolvedRoot);
      rootExists = rootStat.isDirectory() && !rootStat.isSymbolicLink();
    } catch {
      rootExists = false;
    }
    if (!rootExists) continue;

    reportProgress('scan-root', resolvedRoot, -1, true);

    async function walk(dir, depth) {
      if (depth > 8 || totalFiles >= maxFiles) {
        if (totalFiles >= maxFiles) hitCap = true;
        return;
      }
      if (skippedSet.has(normalizePathForCompare(dir))) return;

      reportProgress('readdir', dir, depth, depth <= 1);

      let entries;
      try {
        entries = await fs.promises.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }

      if (entries.length > 1) {
        reportProgress('sort', dir, depth, false);
        try {
          entries.sort((a, b) => ZIP_COLLATOR.compare(a.name, b.name));
        } catch {
          // Keep unsorted order if collator fails on an unusual filename
        }
      }

      for (const entry of entries) {
        if (totalFiles >= maxFiles) {
          hitCap = true;
          break;
        }
        const entryName = entry.name;
        if (
          !entryName ||
          SKIPPED_HIDDEN_RE.test(entryName) ||
          SKIPPED_WATCH_DIRS.has(entryName.toLowerCase())
        ) {
          continue;
        }
        // Skip symlinks, junctions, and Windows reparse points to avoid loops or cloud hydration
        if (entry.isSymbolicLink()) continue;

        const fullPath = path.join(dir, entryName);
        if (skippedSet.has(normalizePathForCompare(fullPath))) continue;

        if (entry.isDirectory()) {
          if (depth <= 1) {
            reportProgress('enter-dir', fullPath, depth, true);
          }
          await walk(fullPath, depth + 1);
          continue;
        }
        if (!entry.isFile()) continue;

        const ext = path.extname(entryName).toLowerCase();
        if (TEMP_DOWNLOAD_EXTS.has(ext)) continue;

        const isArchiveOrBook = ARCHIVE_BOOK_EXTS.has(ext);
        const isImage = IMAGE_EXTS.has(ext);
        if (!isArchiveOrBook && !isImage) continue;

        // Use lstat (never stat) so cloud-only placeholders or links are never hydrated
        let stat;
        try {
          stat = await fs.promises.lstat(fullPath);
        } catch {
          continue;
        }
        if (!stat || stat.isSymbolicLink() || stat.size <= 0) continue;

        const relPath = path.relative(resolvedRoot, fullPath);
        const relParts = relPath.split(path.sep).filter(Boolean);
        if (relParts.length === 0) continue;

        let seriesTitle;
        let seriesKey;
        if (relParts.length === 1) {
          if (isImage) {
            seriesTitle = path.basename(resolvedRoot) || 'Manga Folder';
            seriesKey = `watch::${resolvedRoot}`;
          } else {
            seriesTitle = cleanStem(entryName);
            seriesKey = `watch::${resolvedRoot}::${seriesTitle.toLowerCase()}`;
          }
        } else {
          seriesTitle = relParts[0];
          seriesKey = `watch::${resolvedRoot}::${relParts[0].toLowerCase()}`;
        }

        const parentRelDir = relParts.length > 1 ? relParts.slice(0, -1).join('/') : '';
        const isCoverImage = isImage && relParts.length === 2 && isCoverStem(entryName);
        const nestedPrefix =
          !isImage && relParts.length >= 3
            ? relParts
                .slice(1, -1)
                .join(' / ')
                .replace(/[_-]+/g, ' ')
                .trim()
            : '';
        const baseStem = cleanStem(entryName);
        const archiveChapterName =
          nestedPrefix && !baseStem.toLowerCase().includes(nestedPrefix.toLowerCase())
            ? `${nestedPrefix} — ${baseStem}`
            : baseStem;
        const imgLeafDir = relParts.length >= 2 ? relParts[relParts.length - 2] : seriesTitle;
        const imgNestedPrefix =
          isImage && relParts.length >= 4
            ? relParts
                .slice(1, -2)
                .join(' / ')
                .replace(/[_-]+/g, ' ')
                .trim()
            : '';
        const imgChapterName =
          imgNestedPrefix && !imgLeafDir.toLowerCase().includes(imgNestedPrefix.toLowerCase())
            ? `${imgNestedPrefix} — ${imgLeafDir}`
            : imgLeafDir;

        batch.push({
          rootDir: resolvedRoot,
          fullPath,
          relativePath: relPath.replace(/\\/g, '/'),
          name: entryName,
          size: stat.size,
          mtimeMs: Math.round(stat.mtimeMs),
          seriesKey,
          seriesTitle,
          isImage,
          isCoverImage,
          chapterGroupKey: isImage && !isCoverImage ? `${seriesKey}::img::${parentRelDir}` : undefined,
          chapterName: isImage ? imgChapterName : archiveChapterName,
        });
        totalFiles += 1;
        scannedCount += 1;

        if (batch.length >= CHUNK_SIZE) {
          flushBatch();
          reportProgress('scanning', dir, depth, true);
        }
        if (scannedCount % 120 === 0) {
          await new Promise((resolve) => setImmediate(resolve));
        }
      }
    }

    await walk(resolvedRoot, 0);
    flushBatch();
    reportProgress('root-done', resolvedRoot, -1, true);
  }

  flushBatch();
  send({
    type: 'done',
    totalFiles,
    hitCap,
    elapsedMs: Date.now() - startedAt,
  });
}

if (process.parentPort) {
  process.on('uncaughtException', (err) => {
    send({ type: 'error', message: err?.message || String(err), stack: err?.stack || '' });
  });
  process.on('unhandledRejection', (reason) => {
    send({
      type: 'error',
      message: reason instanceof Error ? reason.message : String(reason),
      stack: reason instanceof Error ? reason.stack || '' : '',
    });
  });
  process.parentPort.on('message', (event) => {
    const msg = event?.data;
    if (!msg || msg.type !== 'scan') return;
    runScan(msg)
      .catch((err) => {
        send({
          type: 'error',
          message: err?.message || String(err),
          stack: err?.stack || '',
        });
      })
      .finally(() => {
        setTimeout(() => process.exit(0), 25);
      });
  });
} else {
  process.exit(1);
}
