import 'dotenv/config';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { spawn, spawnSync } from 'child_process';
import { fileURLToPath, pathToFileURL } from 'url';
import { prisma } from '../src/db/prisma.js';
import { getJwtSecret } from '../src/config/jwt.js';
import { createSecurityStateStore } from '../src/db/securityStateStore.js';
import {
  DEFAULT_LOCAL_DB_DIR,
  DEFAULT_LOCAL_UPLOADS_DIR,
  PERSISTENT_JSON_FILES,
  REQUIRED_UPLOAD_SUBDIRS,
  ensurePersistentStorage
} from '../src/db/storagePaths.js';
import { runInitPersistentStorage } from './initPersistentStorage.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GATEWAY_ROOT = path.resolve(__dirname, '..');

const results = [];
const createdUserIds = [];
const createdAuditIds = [];
const childProcesses = [];

function record(category, name, passed, details = '') {
  results.push({ category, name, passed: Boolean(passed), details });
  console.log(`[${passed ? 'PASS' : 'FAIL'}] [${category}] ${name}${details ? ` — ${details}` : ''}`);
  if (!passed) process.exitCode = 1;
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex').toUpperCase();
}

function snapshotTree(rootDir, { onlyJsonPrefix = false } = {}) {
  const files = {};
  if (!fs.existsSync(rootDir)) return files;
  const walk = (dir, prefix = '') => {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(full, rel);
      } else if (entry.isFile()) {
        if (onlyJsonPrefix && !entry.name.includes('.json')) continue;
        files[rel] = { size: fs.statSync(full).size, sha256: sha256File(full) };
      }
    }
  };
  walk(rootDir);
  return files;
}

async function getPgCounts() {
  const models = [
    'user',
    'role',
    'student',
    'teacher',
    'class',
    'studentAttendance',
    'onlineExam',
    'questionPaperResource',
    'schoolSettings',
    'securityAuditLog'
  ];
  const counts = {};
  for (const m of models) {
    counts[m] = await prisma[m].count();
  }
  return counts;
}

async function startGatewayChild({ port, persistentDbDir, uploadsDir }) {
  const env = {
    ...process.env,
    PORT: String(port),
    NODE_ENV: process.env.NODE_ENV || 'development',
    PERSISTENT_DB_DIR: persistentDbDir,
    UPLOADS_DIR: uploadsDir,
    REDIS_URL: ''
  };
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: GATEWAY_ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  childProcesses.push(proc);

  let logs = '';
  proc.stdout.on('data', (d) => { logs += d.toString(); });
  proc.stderr.on('data', (d) => { logs += d.toString(); });

  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 20000;
  let healthy = false;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`Gateway child exited early (${proc.exitCode}): ${logs.slice(-600)}`);
    }
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) {
        healthy = true;
        break;
      }
    } catch {
      // Wait for socket
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  if (!healthy) {
    throw new Error(`Gateway child failed health check within 20s: ${logs.slice(-600)}`);
  }
  return { proc, baseUrl, getLogs: () => logs };
}

async function stopChild(proc) {
  if (!proc || proc.exitCode !== null) return;
  proc.kill('SIGTERM');
  await Promise.race([
    new Promise((resolve) => proc.once('exit', resolve)),
    new Promise((resolve) => setTimeout(() => {
      if (proc.exitCode === null) proc.kill('SIGKILL');
      resolve();
    }, 4000))
  ]);
}

async function main() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'qelvora-phase3b2-'));
  const tmpDbDir = path.join(tempRoot, 'persistent-db');
  const tmpUploadsDir = path.join(tempRoot, 'uploads');

  const beforeJsonSnap = snapshotTree(DEFAULT_LOCAL_DB_DIR, { onlyJsonPrefix: true });
  const beforeUploadsSnap = snapshotTree(DEFAULT_LOCAL_UPLOADS_DIR);
  const beforePgCounts = await getPgCounts();

  try {
    // 1. Fresh volume bootstrap preserves all existing JSON & upload files + hashes
    const init1 = runInitPersistentStorage({
      persistentDbDir: tmpDbDir,
      uploadsRootDir: tmpUploadsDir,
      logger: null
    });
    const tmpJsonAfterInit1 = snapshotTree(tmpDbDir, { onlyJsonPrefix: true });
    const tmpUploadsAfterInit1 = snapshotTree(tmpUploadsDir);
    const subdirsPresent = REQUIRED_UPLOAD_SUBDIRS.every((d) => fs.existsSync(path.join(tmpUploadsDir, d)));
    const allJsonCopiedWithExactHashes = PERSISTENT_JSON_FILES.every((f) =>
      beforeJsonSnap[f] && tmpJsonAfterInit1[f] && beforeJsonSnap[f].sha256 === tmpJsonAfterInit1[f].sha256
    );
    const allUploadsCopiedWithExactHashes = Object.keys(beforeUploadsSnap).every((k) =>
      tmpUploadsAfterInit1[k] && beforeUploadsSnap[k].sha256 === tmpUploadsAfterInit1[k].sha256
    );

    record(
      'Bootstrap',
      'Initial non-destructive seed preserves all JSON & upload hashes + creates 8 upload subdirs',
      init1.dbWritable &&
        init1.uploadsWritable &&
        subdirsPresent &&
        init1.copiedJsonFiles.length === PERSISTENT_JSON_FILES.length &&
        allJsonCopiedWithExactHashes &&
        allUploadsCopiedWithExactHashes,
      `copiedJson=${init1.copiedJsonFiles.length}, copiedUploads=${init1.copiedUploadFiles.length}, subdirsOk=${subdirsPresent}`
    );

    // 2. Anti-overwrite guarantee on subsequent re-init (rebuild simulation)
    const tmpFeesFile = path.join(tmpDbDir, 'feesData.json');
    const parsedFees = JSON.parse(fs.readFileSync(tmpFeesFile, 'utf8'));
    parsedFees.__phase3b2Marker = { probe: 'persist-ok', ts: Date.now() };
    fs.writeFileSync(tmpFeesFile, JSON.stringify(parsedFees, null, 2), 'utf8');
    const modifiedFeesHash = sha256File(tmpFeesFile);

    const tmpSecFile = path.join(tmpDbDir, 'securityStateData.json');
    const isolatedSecStore = createSecurityStateStore({ stateFilePath: tmpSecFile });
    const bumpedTv = isolatedSecStore.incrementUserTokenVersion('phase3b2_synthetic_user', 'probe');
    isolatedSecStore.markPasswordResetRequired('phase3b2_synthetic_user', 'test');
    const modifiedSecHash = sha256File(tmpSecFile);

    const rebuildProbeFile = path.join(tmpUploadsDir, 'online_exams', 'phase3b2_rebuild_probe.txt');
    fs.writeFileSync(rebuildProbeFile, 'phase3b2-upload-survivor', 'utf8');
    const probeUploadHash = sha256File(rebuildProbeFile);

    const init2 = runInitPersistentStorage({
      persistentDbDir: tmpDbDir,
      uploadsRootDir: tmpUploadsDir,
      logger: null
    });

    record(
      'AntiOverwrite',
      'Second init/rebuild does NOT overwrite existing runtime JSON, security state, or uploaded files',
      init2.copiedJsonFiles.length === 0 &&
        init2.copiedUploadFiles.length === 0 &&
        sha256File(tmpFeesFile) === modifiedFeesHash &&
        sha256File(tmpSecFile) === modifiedSecHash &&
        sha256File(rebuildProbeFile) === probeUploadHash,
      `copiedJson=${init2.copiedJsonFiles.length}, copiedUploads=${init2.copiedUploadFiles.length}`
    );

    // 3. Subprocess JSON store read/write persistence using PERSISTENT_DB_DIR
    const storageModuleUrl = pathToFileURL(path.join(GATEWAY_ROOT, 'src/db/storagePaths.js')).href;
    const aiStoreUrl = pathToFileURL(path.join(GATEWAY_ROOT, 'src/db/aiSettingsStore.js')).href;
    const secStoreUrl = pathToFileURL(path.join(GATEWAY_ROOT, 'src/db/securityStateStore.js')).href;

    const writeChild = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
        import { resolveJsonStoreFile } from '${storageModuleUrl}';
        import { aiSettingsStore } from '${aiStoreUrl}';
        import { getUserTokenVersion, isPasswordResetRequired } from '${secStoreUrl}';
        aiSettingsStore.incrementDailyLimit('phase3b2_test');
        const tv = getUserTokenVersion('phase3b2_synthetic_user');
        const mustChange = isPasswordResetRequired('phase3b2_synthetic_user');
        console.log(JSON.stringify({ aiFile: resolveJsonStoreFile('aiSettingsData.json'), tv, mustChange }));
        `
      ],
      {
        cwd: GATEWAY_ROOT,
        env: { ...process.env, PERSISTENT_DB_DIR: tmpDbDir, UPLOADS_DIR: tmpUploadsDir },
        encoding: 'utf8'
      }
    );
    const writeOut = writeChild.status === 0 ? JSON.parse(writeChild.stdout.trim().split('\n').pop()) : null;

    const readChild = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
        import { aiSettingsStore } from '${aiStoreUrl}';
        import { getUserTokenVersion, isPasswordResetRequired } from '${secStoreUrl}';
        const today = aiSettingsStore.getTodayKey();
        const count = aiSettingsStore.usageCounters?.[today]?.users?.phase3b2_test || 0;
        console.log(JSON.stringify({ count, tv: getUserTokenVersion('phase3b2_synthetic_user'), mustChange: isPasswordResetRequired('phase3b2_synthetic_user') }));
        `
      ],
      {
        cwd: GATEWAY_ROOT,
        env: { ...process.env, PERSISTENT_DB_DIR: tmpDbDir, UPLOADS_DIR: tmpUploadsDir },
        encoding: 'utf8'
      }
    );
    const readOut = readChild.status === 0 ? JSON.parse(readChild.stdout.trim().split('\n').pop()) : null;

    record(
      'JsonSubprocess',
      'AI settings & security state persist across fresh Node process restarts in PERSISTENT_DB_DIR',
      Boolean(writeOut?.aiFile?.startsWith(tmpDbDir)) &&
        writeOut?.tv === bumpedTv &&
        writeOut?.mustChange === true &&
        readOut?.count >= 1 &&
        readOut?.tv === bumpedTv &&
        readOut?.mustChange === true,
      `write=${JSON.stringify(writeOut)}, read=${JSON.stringify(readOut)}`
    );

    // 4. Live Gateway spawn -> upload/download + token revocation -> Gateway restart -> verify persistence
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const teacherPasswordHash = await bcrypt.hash('Temp3B2Pass!', 10);
    const teacherUser = await prisma.user.create({
      data: {
        name: 'Phase3B2 Storage Probe Teacher',
        email: `phase3b2_teacher_${suffix}@qelvora.local`,
        password_hash: teacherPasswordHash,
        role: 'teacher',
        isActive: true
      }
    });
    createdUserIds.push(teacherUser.id);

    const jwtSecret = getJwtSecret();
    const tokenV0 = jwt.sign(
      { id: teacherUser.id, role: 'teacher', name: teacherUser.name, email: teacherUser.email, tv: 1 },
      jwtSecret,
      { expiresIn: '30m' }
    );

    const testPort = 8039;
    let gw1 = await startGatewayChild({ port: testPort, persistentDbDir: tmpDbDir, uploadsDir: tmpUploadsDir });
    let uploadedUrl = '';
    const samplePdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n% Phase3B2 Restart Probe\n', 'utf8');

    try {
      const form = new FormData();
      form.append('file', new Blob([samplePdfBytes], { type: 'application/pdf' }), `phase3b2_probe_${suffix}.pdf`);
      form.append('subject', 'Physics');

      const upRes = await fetch(`${gw1.baseUrl}/api/online-exam/upload-paper`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenV0}` },
        body: form
      });
      const upJson = await upRes.json();
      uploadedUrl = upJson?.data?.url || '';

      const dlRes1 = await fetch(`${gw1.baseUrl}${uploadedUrl}`, {
        headers: { Authorization: `Bearer ${tokenV0}` }
      });
      const dlBuf1 = Buffer.from(await dlRes1.arrayBuffer());

      // Trigger logout revocation which persists to tmpDbDir/securityStateData.json
      const logoutRes = await fetch(`${gw1.baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenV0}` }
      });

      record(
        'GatewayLive',
        'Upload/download temp PDF and logout revocation work in Gateway instance #1',
        upRes.status === 200 &&
          uploadedUrl.startsWith('/uploads/online_exams/') &&
          dlRes1.status === 200 &&
          Buffer.compare(dlBuf1, samplePdfBytes) === 0 &&
          logoutRes.status === 200,
        `upload=${upRes.status}, url=${uploadedUrl}, dl1=${dlRes1.status}, logout=${logoutRes.status}`
      );
    } finally {
      await stopChild(gw1.proc);
    }

    // Restart Gateway instance #2 on same isolated PERSISTENT_DB_DIR & UPLOADS_DIR
    const gw2 = await startGatewayChild({ port: testPort, persistentDbDir: tmpDbDir, uploadsDir: tmpUploadsDir });
    try {
      const restartedSecStore = createSecurityStateStore({ stateFilePath: tmpSecFile });
      const currentTv = restartedSecStore.getUserTokenVersion(teacherUser.id);
      const tokenV1 = jwt.sign(
        { id: teacherUser.id, role: 'teacher', name: teacherUser.name, email: teacherUser.email, tv: currentTv },
        jwtSecret,
        { expiresIn: '30m' }
      );

      const revokedProbe = await fetch(`${gw2.baseUrl}/api/fees/settings`, {
        headers: { Authorization: `Bearer ${tokenV0}` }
      });
      const dlRes2 = await fetch(`${gw2.baseUrl}${uploadedUrl}`, {
        headers: { Authorization: `Bearer ${tokenV1}` }
      });
      const dlBuf2 = Buffer.from(await dlRes2.arrayBuffer());

      const baselineRes = await fetch(`${gw2.baseUrl}/uploads/resources/NCERT_Class_10_Physics_Electricity.pdf`, {
        headers: { Authorization: `Bearer ${tokenV1}` }
      });

      record(
        'GatewayRestart',
        'Uploaded file, baseline assets, and revoked security state survive full Gateway restart',
        currentTv >= 2 &&
          revokedProbe.status === 401 &&
          dlRes2.status === 200 &&
          Buffer.compare(dlBuf2, samplePdfBytes) === 0 &&
          baselineRes.status === 200,
        `currentTv=${currentTv}, revokedAfterRestart=${revokedProbe.status}, uploadedAfterRestart=${dlRes2.status}, baselineAfterRestart=${baselineRes.status}`
      );
    } finally {
      await stopChild(gw2.proc);
    }
  } finally {
    for (const p of childProcesses) {
      await stopChild(p);
    }
    if (createdUserIds.length > 0) {
      await prisma.securityAuditLog.deleteMany({
        where: { userOrRole: { startsWith: 'phase3b2_teacher_' } }
      }).catch(() => {});
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => {});
    }
    if (createdAuditIds.length > 0) {
      await prisma.securityAuditLog.deleteMany({ where: { id: { in: createdAuditIds } } }).catch(() => {});
    }
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }

  // 5. Verify workspace src/db/*.json*, workspace uploads/*, and PostgreSQL row counts are 100% unchanged!
  const afterJsonSnap = snapshotTree(DEFAULT_LOCAL_DB_DIR, { onlyJsonPrefix: true });
  const afterUploadsSnap = snapshotTree(DEFAULT_LOCAL_UPLOADS_DIR);
  const afterPgCounts = await getPgCounts();

  const workspaceJsonUnchanged = JSON.stringify(beforeJsonSnap) === JSON.stringify(afterJsonSnap);
  const workspaceUploadsUnchanged = JSON.stringify(beforeUploadsSnap) === JSON.stringify(afterUploadsSnap);
  const pgCountsUnchanged = JSON.stringify(beforePgCounts) === JSON.stringify(afterPgCounts);

  record(
    'WorkspaceIntegrity',
    'Workspace src/db JSON files, uploads/*, and PostgreSQL counts remain byte-for-byte unchanged',
    workspaceJsonUnchanged && workspaceUploadsUnchanged && pgCountsUnchanged,
    `jsonOk=${workspaceJsonUnchanged} (${Object.keys(afterJsonSnap).length}), uploadsOk=${workspaceUploadsUnchanged} (${Object.keys(afterUploadsSnap).length}), pgOk=${pgCountsUnchanged}`
  );

  const passedCount = results.filter((r) => r.passed).length;
  console.log(`\n=== PHASE 3B.2 STORAGE VERIFICATION SUMMARY: ${passedCount}/${results.length} PASSED ===`);
  if (passedCount !== results.length) {
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error('Fatal testPhase3B2PersistentStorage error:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
