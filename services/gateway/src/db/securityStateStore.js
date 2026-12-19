import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { resolveJsonStoreFile } from './storagePaths.js';

const DEFAULT_STATE_FILE = resolveJsonStoreFile('securityStateData.json');

function computePayloadChecksum(dataObj) {
  const canonical = JSON.stringify({
    mustChangePassword: dataObj.mustChangePassword || {},
    tokensInvalidatedAfter: dataObj.tokensInvalidatedAfter || {},
    tokenVersions: dataObj.tokenVersions || {},
    globalRevokedBeforeMs: Number(dataObj.globalRevokedBeforeMs || 0)
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

function normalizeParsedState(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Security state root must be a JSON object');
  }
  const normalized = {
    mustChangePassword: parsed.mustChangePassword && typeof parsed.mustChangePassword === 'object' && !Array.isArray(parsed.mustChangePassword)
      ? parsed.mustChangePassword
      : {},
    tokensInvalidatedAfter: parsed.tokensInvalidatedAfter && typeof parsed.tokensInvalidatedAfter === 'object' && !Array.isArray(parsed.tokensInvalidatedAfter)
      ? parsed.tokensInvalidatedAfter
      : {},
    tokenVersions: parsed.tokenVersions && typeof parsed.tokenVersions === 'object' && !Array.isArray(parsed.tokenVersions)
      ? parsed.tokenVersions
      : {},
    globalRevokedBeforeMs: Number(parsed.globalRevokedBeforeMs || 0)
  };

  if (parsed._meta && parsed._meta.checksum) {
    const expected = computePayloadChecksum(normalized);
    if (expected !== parsed._meta.checksum) {
      throw new Error('Security state checksum verification failed (possible file tampering or truncation)');
    }
  }

  return normalized;
}

function writeJsonAtomic(filePath, contentStr) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpFile = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpFile, contentStr, 'utf8');
  fs.renameSync(tmpFile, filePath);
}

export function createSecurityStateStore({ stateFilePath = DEFAULT_STATE_FILE } = {}) {
  const backupFilePath = `${stateFilePath}.bak`;
  let inMemoryState = null;
  let recoveryStatus = {
    mode: 'unloaded',
    corruptedRecovered: false,
    missingRecoveredFailClosed: false,
    dbSynced: false,
    lastRecoveredAt: null
  };

  function persistState(state) {
    const core = {
      mustChangePassword: state.mustChangePassword || {},
      tokensInvalidatedAfter: state.tokensInvalidatedAfter || {},
      tokenVersions: state.tokenVersions || {},
      globalRevokedBeforeMs: Number(state.globalRevokedBeforeMs || 0)
    };
    const envelope = {
      ...core,
      _meta: {
        schemaVersion: 2,
        updatedAt: new Date().toISOString(),
        checksum: computePayloadChecksum(core)
      }
    };
    const serialized = JSON.stringify(envelope, null, 2);
    writeJsonAtomic(stateFilePath, serialized);
    writeJsonAtomic(backupFilePath, serialized);
  }

  function tryReadValidatedFile(targetPath) {
    if (!fs.existsSync(targetPath)) return null;
    const raw = fs.readFileSync(targetPath, 'utf8');
    const parsed = JSON.parse(raw);
    return normalizeParsedState(parsed);
  }

  function loadState() {
    if (inMemoryState) return inMemoryState;

    const primaryExists = fs.existsSync(stateFilePath);
    const backupExists = fs.existsSync(backupFilePath);

    if (primaryExists) {
      try {
        inMemoryState = tryReadValidatedFile(stateFilePath);
        recoveryStatus = { ...recoveryStatus, mode: 'primary_ok' };
        // Ensure backup mirror exists and legacy v1 state is upgraded smoothly without resetting data
        if (!backupExists) {
          try { persistState(inMemoryState); } catch (_) {}
        }
        return inMemoryState;
      } catch (primaryErr) {
        console.error('[SECURITY] Primary security state file failed validation:', primaryErr.message);
        try {
          fs.copyFileSync(stateFilePath, `${stateFilePath}.corrupt.${Date.now()}`);
        } catch (_) {}

        if (backupExists) {
          try {
            inMemoryState = tryReadValidatedFile(backupFilePath);
            recoveryStatus = {
              ...recoveryStatus,
              mode: 'restored_from_verified_backup',
              corruptedRecovered: true,
              lastRecoveredAt: new Date().toISOString()
            };
            persistState(inMemoryState);
            console.warn('[SECURITY] Recovered verified security state from .bak mirror.');
            return inMemoryState;
          } catch (bakErr) {
            console.error('[SECURITY] Backup security state file also invalid:', bakErr.message);
          }
        }

        // Fail closed when both primary and backup are corrupted
        const failClosedEpoch = Date.now();
        inMemoryState = {
          mustChangePassword: {},
          tokensInvalidatedAfter: {},
          tokenVersions: {},
          globalRevokedBeforeMs: failClosedEpoch
        };
        recoveryStatus = {
          ...recoveryStatus,
          mode: 'corrupt_fail_closed',
          corruptedRecovered: true,
          lastRecoveredAt: new Date().toISOString()
        };
        persistState(inMemoryState);
        return inMemoryState;
      }
    }

    if (backupExists) {
      try {
        inMemoryState = tryReadValidatedFile(backupFilePath);
        recoveryStatus = {
          ...recoveryStatus,
          mode: 'restored_from_verified_backup',
          corruptedRecovered: false,
          lastRecoveredAt: new Date().toISOString()
        };
        persistState(inMemoryState);
        console.warn('[SECURITY] Primary security state file missing; restored from verified .bak mirror.');
        return inMemoryState;
      } catch (bakErr) {
        console.error('[SECURITY] Backup security state invalid during missing-primary recovery:', bakErr.message);
      }
    }

    // Neither primary nor backup exists yet
    inMemoryState = {
      mustChangePassword: {},
      tokensInvalidatedAfter: {},
      tokenVersions: {},
      globalRevokedBeforeMs: 0
    };
    recoveryStatus = {
      ...recoveryStatus,
      mode: 'missing_uninitialized',
      lastRecoveredAt: new Date().toISOString()
    };
    return inMemoryState;
  }

  /**
   * Startup / post-load DB reconciliation:
   * - If state files were missing on an already-populated database, fail closed
   *   so pre-existing tokens cannot silently bypass revocation or password resets.
   * - Hydrates active mustChangePassword & token invalidation timestamps from PostgreSQL SecurityAuditLog.
   */
  async function syncSecurityStateWithDatabase(prisma) {
    const state = loadState();
    try {
      const existingUsersCount = await prisma.user.count();
      if (recoveryStatus.mode === 'missing_uninitialized') {
        if (existingUsersCount > 0) {
          state.globalRevokedBeforeMs = Math.max(Number(state.globalRevokedBeforeMs || 0), Date.now());
          recoveryStatus.mode = 'missing_existing_db_fail_closed';
          recoveryStatus.missingRecoveredFailClosed = true;
          console.warn('[SECURITY] securityStateData.json was missing with existing DB users; failing closed for prior tokens.');
        } else {
          recoveryStatus.mode = 'fresh_db_initialized';
        }
        persistState(state);
      }

      // Rebuild per-user mustChangePassword & invalidation timestamps from SecurityAuditLog
      const securityEvents = await prisma.securityAuditLog.findMany({
        where: {
          action: {
            in: [
              'ADMIN_PASSWORD_RESET',
              'USER_PASSWORD_CHANGED',
              'USER_LOGOUT',
              'ADMIN_ACCOUNT_DISABLED',
              'ADMIN_PASSWORD_SET',
              'ADMIN_ROLE_CHANGED'
            ]
          }
        },
        orderBy: { timestamp: 'asc' }
      }).catch(() => []);

      let changed = false;
      for (const evt of securityEvents) {
        const match = String(evt.details || '').match(/targetUser=([a-zA-Z0-9-]+)/);
        if (!match) continue;
        const uid = match[1];
        const evtMs = new Date(evt.timestamp).getTime();
        if (!Number.isFinite(evtMs)) continue;

        const prevInv = Number(state.tokensInvalidatedAfter[uid] || 0);
        if (evtMs > prevInv) {
          state.tokensInvalidatedAfter[uid] = evtMs;
          changed = true;
        }

        if (evt.action === 'ADMIN_PASSWORD_RESET') {
          const prevReq = state.mustChangePassword[uid];
          const prevReqMs = prevReq?.issuedAt ? new Date(prevReq.issuedAt).getTime() : 0;
          if (!prevReq?.required || evtMs > prevReqMs) {
            state.mustChangePassword[uid] = { required: true, issuedAt: new Date(evtMs).toISOString() };
            changed = true;
          }
        } else if (evt.action === 'USER_PASSWORD_CHANGED' || evt.action === 'ADMIN_PASSWORD_SET') {
          const prevReq = state.mustChangePassword[uid];
          const prevReqMs = prevReq?.issuedAt ? new Date(prevReq.issuedAt).getTime() : 0;
          if (evt.action === 'USER_PASSWORD_CHANGED' && prevReq?.required && evtMs >= prevReqMs) {
            delete state.mustChangePassword[uid];
            changed = true;
          }
        }
      }

      if (changed) {
        persistState(state);
      }
      recoveryStatus.dbSynced = true;
    } catch (err) {
      console.warn('[SECURITY] Security state DB sync warning:', err.message);
    }
    return recoveryStatus;
  }

  /**
   * Reconciles a single user's runtime security flags from PostgreSQL SecurityAuditLog
   * (defends against stale-backup restores mid-flight without waiting for restart).
   */
  async function reconcileUserSecurityFromDb(prisma, userId) {
    if (!prisma || !userId) return;
    const state = loadState();
    const uid = String(userId);
    try {
      const events = await prisma.securityAuditLog.findMany({
        where: {
          action: {
            in: [
              'ADMIN_PASSWORD_RESET',
              'USER_PASSWORD_CHANGED',
              'USER_LOGOUT',
              'ADMIN_ACCOUNT_DISABLED',
              'ADMIN_PASSWORD_SET',
              'ADMIN_ROLE_CHANGED'
            ]
          },
          details: { contains: `targetUser=${uid}` }
        },
        orderBy: { timestamp: 'asc' }
      });

      let changed = false;
      for (const evt of events) {
        const evtMs = new Date(evt.timestamp).getTime();
        if (!Number.isFinite(evtMs)) continue;
        if (evtMs > Number(state.tokensInvalidatedAfter[uid] || 0)) {
          state.tokensInvalidatedAfter[uid] = evtMs;
          changed = true;
        }
        if (evt.action === 'ADMIN_PASSWORD_RESET') {
          const curReqMs = state.mustChangePassword[uid]?.issuedAt ? new Date(state.mustChangePassword[uid].issuedAt).getTime() : 0;
          if (!state.mustChangePassword[uid]?.required || evtMs > curReqMs) {
            state.mustChangePassword[uid] = { required: true, issuedAt: new Date(evtMs).toISOString() };
            changed = true;
          }
        } else if (evt.action === 'USER_PASSWORD_CHANGED') {
          const curReqMs = state.mustChangePassword[uid]?.issuedAt ? new Date(state.mustChangePassword[uid].issuedAt).getTime() : 0;
          if (state.mustChangePassword[uid]?.required && evtMs >= curReqMs) {
            delete state.mustChangePassword[uid];
            changed = true;
          }
        }
      }
      if (changed) {
        persistState(state);
      }
    } catch (_) {}
  }

  function markPasswordResetRequired(userId) {
    if (!userId) return;
    const state = loadState();
    state.mustChangePassword[String(userId)] = {
      required: true,
      issuedAt: new Date().toISOString()
    };
    persistState(state);
  }

  function clearPasswordResetRequired(userId) {
    if (!userId) return;
    const state = loadState();
    if (state.mustChangePassword[String(userId)]) {
      delete state.mustChangePassword[String(userId)];
      persistState(state);
    }
  }

  function isPasswordResetRequired(userId) {
    if (!userId) return false;
    const state = loadState();
    return Boolean(state.mustChangePassword[String(userId)]?.required);
  }

  function invalidateTokensBefore(userId, timestampMs = Date.now()) {
    if (!userId) return;
    const state = loadState();
    state.tokensInvalidatedAfter[String(userId)] = Math.max(
      Number(state.tokensInvalidatedAfter[String(userId)] || 0),
      Number(timestampMs)
    );
    persistState(state);
  }

  function isTokenIssuedBeforeInvalidation(userId, jwtIatSeconds, jwtIssuedAtMs = null) {
    const state = loadState();
    const tokenMs = jwtIssuedAtMs ? Number(jwtIssuedAtMs) : (jwtIatSeconds ? Number(jwtIatSeconds) * 1000 : 0);
    if (!tokenMs) return true;

    const globalCutMs = Number(state.globalRevokedBeforeMs || 0);
    if (globalCutMs > 0) {
      if (jwtIssuedAtMs) {
        if (Number(jwtIssuedAtMs) < globalCutMs) return true;
      } else if (Number(jwtIatSeconds) < Math.floor(globalCutMs / 1000)) {
        return true;
      }
    }

    if (!userId) return false;
    const userCutMs = Number(state.tokensInvalidatedAfter[String(userId)] || 0);
    if (!userCutMs) return false;

    if (jwtIssuedAtMs) {
      return Number(jwtIssuedAtMs) < userCutMs;
    }
    const invalidatedSec = Math.floor(userCutMs / 1000);
    return Number(jwtIatSeconds) < invalidatedSec;
  }

  function getUserTokenVersion(userId) {
    if (!userId) return 1;
    const state = loadState();
    return Number(state.tokenVersions[String(userId)] || 1);
  }

  function incrementUserTokenVersion(userId) {
    if (!userId) return 1;
    const state = loadState();
    const next = Number(state.tokenVersions[String(userId)] || 1) + 1;
    state.tokenVersions[String(userId)] = next;
    state.tokensInvalidatedAfter[String(userId)] = Math.max(
      Number(state.tokensInvalidatedAfter[String(userId)] || 0),
      Date.now()
    );
    persistState(state);
    return next;
  }

  function resetInMemoryCacheForTest() {
    inMemoryState = null;
  }

  function getSecurityStateStatus() {
    loadState();
    return { ...recoveryStatus, stateFilePath, backupFilePath };
  }

  return {
    markPasswordResetRequired,
    clearPasswordResetRequired,
    isPasswordResetRequired,
    invalidateTokensBefore,
    isTokenIssuedBeforeInvalidation,
    getUserTokenVersion,
    incrementUserTokenVersion,
    syncSecurityStateWithDatabase,
    reconcileUserSecurityFromDb,
    resetInMemoryCacheForTest,
    getSecurityStateStatus
  };
}

const defaultStore = createSecurityStateStore({ stateFilePath: DEFAULT_STATE_FILE });

export const {
  markPasswordResetRequired,
  clearPasswordResetRequired,
  isPasswordResetRequired,
  invalidateTokensBefore,
  isTokenIssuedBeforeInvalidation,
  getUserTokenVersion,
  incrementUserTokenVersion,
  syncSecurityStateWithDatabase,
  reconcileUserSecurityFromDb,
  getSecurityStateStatus
} = defaultStore;
