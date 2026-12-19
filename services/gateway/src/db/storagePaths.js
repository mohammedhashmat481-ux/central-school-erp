import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_LOCAL_DB_DIR = __dirname;
export const DEFAULT_LOCAL_UPLOADS_DIR = path.resolve(__dirname, '../../uploads');

export const PERSISTENT_JSON_FILES = [
  'feesData.json',
  'previousBalanceData.json',
  'promotionData.json',
  'aiSettingsData.json',
  'securityStateData.json',
  'securityStateData.json.bak'
];

export const REQUIRED_UPLOAD_SUBDIRS = [
  'expenses',
  'online_exams',
  'resources',
  'study-materials',
  'employee_docs',
  'summary_tmp',
  'logos',
  'avatars'
];

/**
 * Resolves the persistent directory used for JSON stores and security state.
 * Uses PERSISTENT_DB_DIR (or JSON_STORE_DIR) when configured (e.g. Docker named volume
 * mounted at /app/persistent-db), otherwise preserves src/db/ locally.
 */
export function getPersistentDbDir() {
  const configured = (process.env.PERSISTENT_DB_DIR || process.env.JSON_STORE_DIR || '').trim();
  return configured ? path.resolve(configured) : DEFAULT_LOCAL_DB_DIR;
}

/**
 * Resolves the root uploads directory.
 * Uses UPLOADS_DIR when configured, otherwise preserves services/gateway/uploads
 * (/app/uploads inside Docker).
 */
export function getUploadsRootDir() {
  const configured = (process.env.UPLOADS_DIR || '').trim();
  return configured ? path.resolve(configured) : DEFAULT_LOCAL_UPLOADS_DIR;
}

function copyTreeNonDestructive(srcDir, dstDir, copiedPaths, relPrefix = '') {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(dstDir, { recursive: true });
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      copyTreeNonDestructive(srcPath, dstPath, copiedPaths, relPath);
    } else if (entry.isFile() && !fs.existsSync(dstPath)) {
      fs.copyFileSync(srcPath, dstPath, fs.constants.COPYFILE_EXCL);
      copiedPaths.push(relPath);
    }
  }
}

/**
 * Idempotently prepares persistent storage directories and performs non-destructive
 * one-time seeding of missing JSON / upload files when using external/mounted directories.
 * Never overwrites or deletes existing files.
 */
export function ensurePersistentStorage({
  persistentDbDir = getPersistentDbDir(),
  uploadsRootDir = getUploadsRootDir(),
  seedDbDir = DEFAULT_LOCAL_DB_DIR,
  seedUploadsDir = DEFAULT_LOCAL_UPLOADS_DIR,
  logger = console
} = {}) {
  const resolvedDbDir = path.resolve(persistentDbDir);
  const resolvedUploadsDir = path.resolve(uploadsRootDir);
  const resolvedSeedDbDir = path.resolve(seedDbDir);
  const resolvedSeedUploadsDir = path.resolve(seedUploadsDir);

  fs.mkdirSync(resolvedDbDir, { recursive: true });
  fs.mkdirSync(resolvedUploadsDir, { recursive: true });
  for (const subdir of REQUIRED_UPLOAD_SUBDIRS) {
    fs.mkdirSync(path.join(resolvedUploadsDir, subdir), { recursive: true });
  }

  const copiedJsonFiles = [];
  if (resolvedDbDir !== resolvedSeedDbDir) {
    const targetSecPrimary = path.join(resolvedDbDir, 'securityStateData.json');
    const targetSecBak = path.join(resolvedDbDir, 'securityStateData.json.bak');
    const hadSecPrimaryBefore = fs.existsSync(targetSecPrimary);

    for (const fileName of PERSISTENT_JSON_FILES) {
      if (fileName === 'securityStateData.json.bak') continue;
      const src = path.join(resolvedSeedDbDir, fileName);
      const dst = path.join(resolvedDbDir, fileName);
      if (!fs.existsSync(dst) && fs.existsSync(src)) {
        fs.copyFileSync(src, dst, fs.constants.COPYFILE_EXCL);
        copiedJsonFiles.push(fileName);
      }
    }

    // Seed .bak only alongside initial primary bootstrap so an older seed .bak
    // never clashes with an already-existing newer primary securityStateData.json.
    if (!hadSecPrimaryBefore && !fs.existsSync(targetSecBak)) {
      const srcBak = path.join(resolvedSeedDbDir, 'securityStateData.json.bak');
      if (fs.existsSync(srcBak)) {
        fs.copyFileSync(srcBak, targetSecBak, fs.constants.COPYFILE_EXCL);
        copiedJsonFiles.push('securityStateData.json.bak');
      } else if (fs.existsSync(targetSecPrimary)) {
        fs.copyFileSync(targetSecPrimary, targetSecBak, fs.constants.COPYFILE_EXCL);
        copiedJsonFiles.push('securityStateData.json.bak');
      }
    }
  }

  const copiedUploadFiles = [];
  if (resolvedUploadsDir !== resolvedSeedUploadsDir && fs.existsSync(resolvedSeedUploadsDir)) {
    copyTreeNonDestructive(resolvedSeedUploadsDir, resolvedUploadsDir, copiedUploadFiles);
  }

  if (logger && typeof logger.info === 'function') {
    logger.info(
      `[StorageInit] dbDir="${resolvedDbDir}" uploadsDir="${resolvedUploadsDir}" ` +
      `seededJson=${copiedJsonFiles.length} seededUploads=${copiedUploadFiles.length}`
    );
  }

  return {
    persistentDbDir: resolvedDbDir,
    uploadsRootDir: resolvedUploadsDir,
    usingExternalDbDir: resolvedDbDir !== resolvedSeedDbDir,
    usingExternalUploadsDir: resolvedUploadsDir !== resolvedSeedUploadsDir,
    copiedJsonFiles,
    copiedUploadFiles
  };
}

let initializedDbDir = null;

/**
 * Resolves a persistent JSON store file path and guarantees its parent directory
 * (and initial non-destructive seed copy when PERSISTENT_DB_DIR is set) exists.
 */
export function resolveJsonStoreFile(fileName) {
  const dir = getPersistentDbDir();
  if (initializedDbDir !== dir) {
    ensurePersistentStorage({ persistentDbDir: dir, logger: null });
    initializedDbDir = dir;
  }
  return path.join(dir, fileName);
}

/**
 * Resolves and ensures an upload subdirectory under UPLOADS_DIR / uploads root.
 */
export function resolveUploadSubdir(subdir) {
  const target = path.join(getUploadsRootDir(), subdir);
  fs.mkdirSync(target, { recursive: true });
  return target;
}
