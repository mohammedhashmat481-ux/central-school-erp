import fs from 'fs';
import { pathToFileURL } from 'url';
import {
  ensurePersistentStorage,
  getPersistentDbDir,
  getUploadsRootDir
} from '../src/db/storagePaths.js';

export function verifyDirReadWrite(dirPath) {
  fs.accessSync(dirPath, fs.constants.R_OK | fs.constants.W_OK);
  return true;
}

export function runInitPersistentStorage(options = {}) {
  const result = ensurePersistentStorage(options);
  verifyDirReadWrite(result.persistentDbDir);
  verifyDirReadWrite(result.uploadsRootDir);
  return {
    ...result,
    dbWritable: true,
    uploadsWritable: true
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  try {
    const summary = runInitPersistentStorage();
    console.log(
      `[StorageReady] dbDir="${summary.persistentDbDir}" (writable=${summary.dbWritable}), ` +
      `uploadsDir="${summary.uploadsRootDir}" (writable=${summary.uploadsWritable}), ` +
      `seededJson=${summary.copiedJsonFiles.length}, seededUploads=${summary.copiedUploadFiles.length}`
    );
  } catch (err) {
    console.error(`[StorageInitError] Failed to initialize persistent storage at db="${getPersistentDbDir()}" uploads="${getUploadsRootDir()}":`, err.message);
    process.exit(1);
  }
}
