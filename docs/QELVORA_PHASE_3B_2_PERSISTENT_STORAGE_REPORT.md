# QELVORA SCHOOL ERP — PHASE 3B.2: PERSISTENT STORAGE AND DOCKER DATA PROTECTION REPORT

- **Project:** QELVORA School ERP (Existing Single-School Architecture)
- **Workspace:** `d:\qelvora.in\nalanda pu college\dev_inkedu-main`
- **Phase:** 3B.2 — Persistent Storage and Docker Data Protection (Local Implementation & Verification)
- **Execution Environment:** Local Windows Workstation ONLY (`DOCKER_CLI_AVAILABLE=false`; zero changes to VPS `nalanda.qelvora.in`, GitHub, Prisma schema, or production database)

---

## 1. Original Storage Architecture

Before Phase 3B.2 changes, storage in `docker-compose.yml` and `services/gateway` had the following layout:

| Store / Component | Original Container / Local Path | Persistence Backing in `docker-compose.yml` | Risk Identified |
|---|---|---|---|
| **PostgreSQL (`postgres:16-alpine`)** | `/var/lib/postgresql/data` (`qelvora_school_crm`) | Named volume `nalanda_postgres_data:/var/lib/postgresql/data` | Persistent across rebuilds (`OK`). |
| **Redis (`redis:7-alpine`)** | `/data` | Named volume `nalanda_redis_data:/data` | Persistent across rebuilds (`OK`). |
| **JSON Data Stores + Security State** | `/app/src/db/*.json*` (`feesData.json`, `previousBalanceData.json`, `promotionData.json`, `aiSettingsData.json`, `securityStateData.json`, `securityStateData.json.bak`) | **None** — lived in container writable layer mixed alongside application `.js` modules (`prisma.js`, `*Store.js`) | Any container recreation (`docker compose up -d --build gateway`) **destroyed** all runtime JSON data and security state (`tokenVersions`, `mustChangePassword`). Mounting `/app/src/db/` directly as a volume was unsafe because it would either hide `.js` modules or freeze stale `.js` code across image updates. |
| **Uploaded Documents & Media** | `/app/uploads/*` (`expenses/`, `online_exams/`, `resources/`, `study-materials/`, `employee_docs/`, `summary_tmp/`, `logos/`, `avatars/`) | **None** — lived inside `nalanda_gateway` container writable layer | Container recreation **destroyed** all uploaded receipts, exam papers, study materials, and PDFs. Additionally, `studyMaterialRoutes.js` used `path.resolve('uploads/study-materials')` (cwd-dependent) instead of a unified uploads resolver. |
| **MongoDB (`Expense` / `ExpenseCategory`)** | Local / External URI (`MONGODB_URL` / `MONGO_URL`, fallback `mongodb://127.0.0.1:27017/qelvora_school_crm_db`) | Not defined as a service in `docker-compose.yml`; gateway catches connection errors and returns empty/non-persistent behavior if MongoDB is unreachable | Verified as local/external dependency (unchanged in Phase 3B.2; tracked under Remaining Risks). |
| **AI Service (`nalanda_ai`)** | `/app` (`services/ai`) | Stateless FastAPI service (no persistent local files required) | No change needed. |

Also noted during Phase 1 inspection (`services/gateway/server.js:218-239`):
- `initRemoteDbIfNeeded()` runs `npx prisma db push --skip-generate --accept-data-loss` on startup whenever `DATABASE_URL` does not contain `'localhost'` or `'hostname'`, and runs `seedFreshSchool.js` only if `prisma.user.count() === 0`. Left untouched per Phase 3B.2 scope rule ("Do not change business logic or application workflows"), and documented in Section 9 for Phase 3B.6 hardening.

---

## 2. New Persistent Storage Design

The new design cleanly separates **immutable application code** from **mutable persistent data**, preserving 100% compatibility with local Windows development while protecting Docker deployments:

1. **Centralized Path Resolver (`services/gateway/src/db/storagePaths.js`):**
   - `getPersistentDbDir()`: Uses `process.env.PERSISTENT_DB_DIR` (or `JSON_STORE_DIR`) when set (e.g. `/app/persistent-db` in Docker); otherwise defaults to `services/gateway/src/db/` so local development continues working unchanged.
   - `getUploadsRootDir()`: Uses `process.env.UPLOADS_DIR` when set (e.g. `/app/uploads`); otherwise defaults to `services/gateway/uploads/` (`/app/uploads` inside Docker).
   - `resolveJsonStoreFile(fileName)` & `resolveUploadSubdir(subdir)`: Resolve all store and route paths consistently regardless of process working directory.
2. **Idempotent, Strictly Non-Destructive Bootstrap (`ensurePersistentStorage()` + `scripts/initPersistentStorage.mjs`):**
   - Creates `PERSISTENT_DB_DIR`, `UPLOADS_DIR`, and all 8 required subdirectories (`expenses`, `online_exams`, `resources`, `study-materials`, `employee_docs`, `summary_tmp`, `logos`, `avatars`).
   - When `PERSISTENT_DB_DIR` differs from `/app/src/db` (Docker mode):
     - Copies baseline `.json` files **ONLY if absent** using `fs.copyFileSync(src, dst, fs.constants.COPYFILE_EXCL)`. **Existing files are never overwritten.**
     - Copies `securityStateData.json.bak` **ONLY during initial primary bootstrap** (when `securityStateData.json` did not already exist in the target volume), preventing a stale image `.bak` from mismatching an already-updated runtime primary state.
   - Container startup (`services/gateway/Dockerfile`): `CMD ["sh", "-c", "node scripts/initPersistentStorage.mjs && exec node server.js"]` verifies directory creation, one-time missing-file seeding, and read/write access before launching `server.js` as PID 1 (`exec` preserves clean `SIGTERM` signal handling).
3. **Atomic Same-Volume Writes in Security State (`services/gateway/src/db/securityStateStore.js`):**
   - `writeJsonAtomic` ensures `path.dirname(filePath)` exists and writes temporary files in the same directory (`/app/persistent-db/*.tmp`) before `fs.renameSync(...)`, preventing cross-device `EXDEV` rename errors across Docker volume boundaries.
4. **Unified Upload Path Resolution Across Gateway:**
   - Updated `server.js` static `/uploads` mount and all 5 disk-writing route modules (`expenseRoutes.js`, `onlineExamRoutes.js`, `paperRoutes.js`, `studyMaterialRoutes.js`, `summaryRoutes.js`) to resolve directories via `getUploadsRootDir()` / `resolveUploadSubdir(...)`.

---

## 3. Files Changed

| Status | File Path | Summary of Change |
|---|---|---|
| **Created** | `services/gateway/src/db/storagePaths.js` | Centralized `PERSISTENT_DB_DIR` & `UPLOADS_DIR` resolution and non-destructive `ensurePersistentStorage()` bootstrap. |
| **Created** | `services/gateway/scripts/initPersistentStorage.mjs` | Startup & CLI initializer verifying read/write access and one-time non-destructive seeding before `server.js` boots. |
| **Created** | `services/gateway/scripts/testPhase3B2PersistentStorage.mjs` | Isolated 6-group verification suite (bootstrap hashes, anti-overwrite, subprocess persistence, live upload/download + Gateway restart, workspace/DB integrity). |
| **Created** | `services/gateway/.dockerignore` | Excludes `node_modules/`, `.postgres-school-data/`, `.postgres-data/`, `*.log`, `tmp/` from Docker build context without excluding tracked `src/db/*.json*` or `uploads/`. |
| **Modified** | `docker-compose.yml` | Added `PERSISTENT_DB_DIR=/app/persistent-db`, `UPLOADS_DIR=/app/uploads`, named volumes `nalanda_gateway_json_db:/app/persistent-db` and `nalanda_gateway_uploads:/app/uploads`; preserved `nalanda_postgres_data` and `nalanda_redis_data`. |
| **Modified** | `services/gateway/Dockerfile` | Ensures `/app/persistent-db` and `/app/uploads` exist at build time; runs `node scripts/initPersistentStorage.mjs && exec node server.js`. |
| **Modified** | `services/gateway/server.js` | Calls `ensurePersistentStorage({ logger: console })` on startup and mounts `/uploads` static middleware on `getUploadsRootDir()`. |
| **Modified** | `services/gateway/src/db/feesStore.js` | Resolves `DATA_FILE` via `resolveJsonStoreFile('feesData.json')`. |
| **Modified** | `services/gateway/src/db/previousBalanceStore.js` | Resolves `DATA_FILE` via `resolveJsonStoreFile('previousBalanceData.json')`. |
| **Modified** | `services/gateway/src/db/promotionStore.js` | Resolves `DATA_FILE` via `resolveJsonStoreFile('promotionData.json')`. |
| **Modified** | `services/gateway/src/db/aiSettingsStore.js` | Resolves `DATA_FILE` via `resolveJsonStoreFile('aiSettingsData.json')`. |
| **Modified** | `services/gateway/src/db/securityStateStore.js` | Resolves `DEFAULT_STATE_FILE` via `resolveJsonStoreFile('securityStateData.json')`; ensures parent dir exists in `writeJsonAtomic`. |
| **Modified** | `services/gateway/src/routes/expenseRoutes.js` | Resolves receipts directory via `resolveUploadSubdir('expenses')`. |
| **Modified** | `services/gateway/src/routes/onlineExamRoutes.js` | Resolves exam papers directory via `resolveUploadSubdir('online_exams')`. |
| **Modified** | `services/gateway/src/routes/paperRoutes.js` | Resolves resources directory via `resolveUploadSubdir('resources')`. |
| **Modified** | `services/gateway/src/routes/studyMaterialRoutes.js` | Fixed `path.resolve('uploads/study-materials')` to `resolveUploadSubdir('study-materials')`. |
| **Modified** | `services/gateway/src/routes/summaryRoutes.js` | Resolves temp PDF directory via `resolveUploadSubdir('summary_tmp')`. |
| **Created** | `docs/QELVORA_PHASE_3B_2_PERSISTENT_STORAGE_REPORT.md` | This Phase 3B.2 verification and migration report. |

---

## 4. Docker Volume Configuration

Excerpt from `docker-compose.yml` (`gateway` and `volumes` sections):

```yaml
  gateway:
    build:
      context: ./services/gateway
      dockerfile: Dockerfile
    container_name: nalanda_gateway
    restart: always
    environment:
      ...
      - PERSISTENT_DB_DIR=${PERSISTENT_DB_DIR:-/app/persistent-db}
      - UPLOADS_DIR=${UPLOADS_DIR:-/app/uploads}
    volumes:
      - nalanda_gateway_json_db:/app/persistent-db
      - nalanda_gateway_uploads:/app/uploads
    ...

volumes:
  nalanda_postgres_data:
  nalanda_redis_data:
  nalanda_gateway_json_db:
  nalanda_gateway_uploads:
```

> **Note on Compose Project Naming:** When deployed with `docker compose -p nalanda -f docker-compose.yml`, Docker prefixes the declared volume keys with `nalanda_`, producing host volumes `nalanda_nalanda_postgres_data`, `nalanda_nalanda_redis_data`, `nalanda_nalanda_gateway_json_db`, and `nalanda_nalanda_gateway_uploads` — preserving the exact existing naming convention already live on the VPS for PostgreSQL and Redis.

---

## 5. Before-and-After File Counts and Hashes

All local workspace JSON stores (`6` files) and upload files (`4` files) remained **100% byte-for-byte unchanged** before and after all Phase 3B.2 edits and test runs:

### JSON Stores (`services/gateway/src/db/*.json*`) — Count: `6` Before / `6` After

| File | Size (Bytes) | Before & After SHA-256 |
|---|---|---|
| `aiSettingsData.json` | 6,546 | `8A26825AC817B184815429A77EF55A8A57D5E4B7D19F666854269892809A3742` |
| `feesData.json` | 1,549 | `89221E4C88A504B64E7AA59CE2F03CBA1616134CD87BA87FE30DF5D67F46CFAD` |
| `previousBalanceData.json` | 2,330 | `193364BDCFB7B049ECEBC56EA8033258EF670C63AC08E0BF63BE04F716D7FB2E` |
| `promotionData.json` | 133,115 | `ED448C2022D97A6293EBF460FB3B8FCEC50C805E360EFC771E2282CF68EF3133` |
| `securityStateData.json` | 1,007 | `6F3BB9DBE846A74C17144EBF68987C3BD0DAC283D369CA915F6BF4A54DA1CD0B` |
| `securityStateData.json.bak` | 1,007 | `6F3BB9DBE846A74C17144EBF68987C3BD0DAC283D369CA915F6BF4A54DA1CD0B` |

### Uploaded Files (`services/gateway/uploads/`) — Count: `4` Files (`8` subdirs ensured) Before / `4` Files After

| Relative Path | Size (Bytes) | Before & After SHA-256 |
|---|---|---|
| `online_exams\1797595639201_E2E_1797595638369_physics.pdf` | 1,565 | `5AEF6F0BF85A62C3DA85D4BF849A2EA937DE208D73F3E6F11D4C904D3516FDBA` |
| `resources\CBSE_Class_10_Science_2023_Board_PYQ.pdf` | 3,121 | `F7703DA905F487B7CD4199708A0B3A000E085FB355BA773184D50103735A431D` |
| `resources\NCERT_Class_10_Physics_Electricity.pdf` | 3,584 | `BB4D5E2B999C154433CD14A930D9728A49D4CF71E25080096E569666C92ECB5F` |
| `resources\NCERT_Class_10_Physics_Light_Refraction.pdf` | 3,264 | `3072CD1C776B27F5B444C46984986B2D50E934C4FD0BED503EA7DDECC6E96B1C` |

---

## 6. Data Preservation Verification

- **PostgreSQL Baseline Unchanged (verified after all tests):**
  - `users: 1`, `roles: 5`, `classes: 13`, `schoolSettings: 1`, `attendanceRuleSettings: 1`, `teacherFeedback: 8`, `auditLogs: 0`, `resources: 0`, `onlineExams: 0`.
  - Zero Prisma migrations, zero `db push` runs, zero table resets.
- **Anti-Overwrite & Non-Destructive Seed Behavior Verified (`testPhase3B2PersistentStorage.mjs`):**
  - Initial seed into an empty isolated `PERSISTENT_DB_DIR` + `UPLOADS_DIR` copied all `6` JSON files and `4` upload files with identical SHA-256 hashes and created all `8` upload subdirectories.
  - Modifying isolated `feesData.json`, `securityStateData.json`, and adding an uploaded file, then re-running `runInitPersistentStorage()`, copied `0` files (`copiedJson=0, copiedUploads=0`) and left runtime hashes 100% intact.

---

## 7. Restart, Build, and Syntax Test Results

### Completed Local Tests

| Check / Command | Scope | Result | Notes |
|---|---|---|---|
| `node --check` on all `.js`/`.mjs` in `services/gateway` (`server.js`, `src/`, `scripts/`) | Backend syntax | **PASSED** (`SYNTAX_FAILURES=0`) | Verified after all code edits. |
| `npm --prefix apps/web run build` | Frontend Vite production bundle | **PASSED** (`dist/` built in `21.23s`, `1690` modules) | Zero warnings/errors blocking build. |
| `node scripts/testPhase3B2PersistentStorage.mjs` (against isolated temp dirs & spawned Gateway processes on port `8039`) | Phase 3B.2 storage & restart lifecycle | **6/6 PASSED** | `[Bootstrap]` PASS, `[AntiOverwrite]` PASS, `[JsonSubprocess]` PASS (AI limit + security state persisted across fresh Node spawns), `[GatewayLive]` PASS (`POST /api/online-exam/upload-paper` `200`, authenticated download `200` byte-exact, `POST /api/auth/logout` `200`), `[GatewayRestart]` PASS (after killing Process #1 and starting Process #2 on same temp volumes: old JWT returned `401`, uploaded PDF returned `200` byte-exact, baseline asset returned `200`), `[WorkspaceIntegrity]` PASS (`jsonOk=true`, `uploadsOk=true`, `pgOk=true`). |

### Pending Environment Verification (Docker CLI & WSL2 Unavailable Locally — Exact Blocker)

An explicit check of this local Windows workstation confirmed that **Docker verification is BLOCKED locally**:

- `Get-Command docker, docker-compose, podman` → **none found** on `PATH`.
- Install path checks (`C:\Program Files\Docker\Docker\Docker Desktop.exe`, `C:\Program Files\Docker\Docker\resources\bin\docker.exe`, `C:\ProgramData\DockerDesktop`, `C:\Users\ASUS\AppData\Local\Docker`) → **all `False`**.
- Windows services matching `docker|com.docker|containerd|vmcompute` → **none present**.
- `wsl.exe --status` and `wsl.exe -l -v` → **`The Windows Subsystem for Linux is not installed.`**
- Python YAML check (`python -c "import yaml; ..."`) → `ModuleNotFoundError: No module named 'yaml'`.

Because no local Docker Engine, Docker Desktop, WSL2 distro, or Podman runtime is installed on this workstation, **live Docker verification (`docker compose config`, container build/recreation, and named-volume runtime mounts) did NOT pass and remains BLOCKED until run on a Docker-enabled host.**

### Checklist Status for Phase 3B.2 Final Docker Verification

| # | Verification Item | Status | Evidence / Exact Blocker |
|---|---|---|---|
| 1 | Inspect updated `docker-compose.yml` | **PASSED (Static)** | Verified lines 1–100: `postgres` (`nalanda_postgres_data:/var/lib/postgresql/data`), `redis` (`nalanda_redis_data:/data`), `gateway` (`PERSISTENT_DB_DIR=${PERSISTENT_DB_DIR:-/app/persistent-db}`, `UPLOADS_DIR=${UPLOADS_DIR:-/app/uploads}`, volumes `nalanda_gateway_json_db:/app/persistent-db` and `nalanda_gateway_uploads:/app/uploads`), top-level `volumes` block. |
| 2 | Validate with `docker compose config` locally | **BLOCKED** | No `docker` / `docker-compose` / `wsl` runtime installed locally. |
| 3 | Verify named volumes (`nalanda_gateway_json_db`, `nalanda_gateway_uploads`, `nalanda_postgres_data`, `nalanda_redis_data`) | **STATIC ONLY / RUNTIME BLOCKED** | All 4 volume names declared in `docker-compose.yml`; runtime `docker volume inspect` blocked by missing Docker Engine. |
| 4 | Build and start local gateway container in isolated test env | **BLOCKED** | Missing local Docker daemon / WSL2. |
| 5 | Verify JSON files readable and writable | **APP-LEVEL PASSED / CONTAINER BLOCKED** | Verified via `initPersistentStorage.mjs` (`fs.accessSync R_OK\|W_OK`) and `testPhase3B2PersistentStorage.mjs` (`6/6 PASSED`); inside-container test blocked. |
| 6 | Upload temporary PDF & verify accessibility after gateway container recreation | **NODE-RESTART PASSED / DOCKER RECREATION BLOCKED** | Verified PDF upload/download survival across local Gateway process restarts (`testPhase3B2PersistentStorage.mjs`); Docker container recreation blocked. |
| 7 | Rebuild gateway image and recreate container | **BLOCKED** | Missing local Docker daemon / WSL2. |
| 8 | Verify all test data persists | **NODE-RESTART PASSED / DOCKER VOLUME BLOCKED** | Verified across isolated local Node spawns & Gateway restarts; Docker named-volume persistence blocked locally. |
| 9 | Verify PostgreSQL data and existing local backup hashes remain unchanged | **PASSED (Re-verified)** | Confirmed PostgreSQL row counts (`users:1, roles:5, classes:13, schoolSettings:1, attendanceRuleSettings:1, teacherFeedback:8, auditLogs:0, resources:0, onlineExams:0`), all `6` workspace JSON hashes, all `4` workspace upload hashes, and all `21` Phase 3B.1 backup files under `backups\phase3b1_local_verified_2026-12-19T10-03-10` (e.g., `postgres\qelvora_school_crm.dump` = `CAA100ACEBCBDC2906AC0E9CE51CAC594DDAE72FB80C7F7086024BC3DAD96090`). |
| 10 | Check startup permissions and ownership | **STATIC ONLY / RUNTIME BLOCKED** | `services/gateway/Dockerfile` runs as default `root` (`WORKDIR /app`), executes `mkdir -p /app/persistent-db /app/uploads` during image build, and boots with `CMD ["sh", "-c", "node scripts/initPersistentStorage.mjs && exec node server.js"]`. Runtime `id`/`ls -ld` verification inside container blocked locally. |

### Commands to Run Final Docker Verification on a Separate Docker-Enabled Local/Staging Machine

> **IMPORTANT:** Run these **ONLY on a separate local or staging Docker machine** — **NOT** on the production VPS — because `docker-compose.yml` sets explicit `container_name` values (`nalanda_postgres`, `nalanda_redis`, `nalanda_gateway`), which would conflict with the running production containers.

```bash
# 1. Validate compose file & declared volume keys
docker compose -p nalanda_3b2_test -f docker-compose.yml config >/dev/null && echo "COMPOSE_CONFIG_OK"

# 2. Verify startup build, permissions, JSON R/W & non-destructive seeding in isolated staging volumes
docker compose -p nalanda_3b2_test -f docker-compose.yml build gateway
docker compose -p nalanda_3b2_test -f docker-compose.yml up -d postgres redis gateway
docker exec nalanda_gateway sh -c 'id && ls -ld /app/persistent-db /app/uploads && ls -la /app/persistent-db'

# 3. Simulate runtime JSON write + temp PDF upload, then rebuild & recreate gateway container
docker exec nalanda_gateway sh -c 'printf "%%PDF-1.4\n%%docker-probe\n" > /app/uploads/online_exams/docker_3b2_probe.pdf && sha256sum /app/uploads/online_exams/docker_3b2_probe.pdf /app/persistent-db/feesData.json'
docker compose -p nalanda_3b2_test -f docker-compose.yml up -d --build --force-recreate gateway

# 4. Verify persisted files & volume list remain intact after container recreation
docker exec nalanda_gateway sh -c 'sha256sum /app/uploads/online_exams/docker_3b2_probe.pdf /app/persistent-db/feesData.json'
docker volume ls | grep nalanda_3b2_test
```

---

## 8. Security Regression Results

Executed both existing security regression suites against an isolated Gateway instance on `127.0.0.1:8020` using an isolated temporary `PERSISTENT_DB_DIR`:

| Suite | Result | Verified Checks |
|---|---|---|
| `node scripts/testPhase2Security.mjs` | **17/17 PASSED** | JWT secret validation, all 6 role logins, disabled user login/mid-session revocation, 23 unauthenticated 401 checks + face-login 403, student/teacher/parent/accountant RBAC & IDOR isolation, forged/ghost token 401, revoked permissions, unauthorized uploads (403) & `.exe` rejection (400), private `/uploads` auth/RBAC/traversal protection + public `/uploads/logos` (`200`), direct-login impersonation + audit log, password reset & no plaintext leak, 14 self-service/role regression workflows. |
| `node scripts/testPhase2_1Verification.mjs` | **6/6 PASSED** | Role logins, Face/QR UI safely disabled, `startDateTime`/`endDateTime`/section/student exam PDF access rules, Summary IDOR (`GET`/`PUT`/`DELETE`), logout/reset/temp-password revocation gate, and security runtime state corruption/missing/stale-backup recovery. |

---

## 9. Remaining Risks

1. **Pre-Upgrade Live Container Extraction Risk on VPS (HIGH):** The currently running VPS container `nalanda_gateway` stores existing production JSON files in `/app/src/db/*.json*` and uploaded documents in `/app/uploads/` inside its writable container layer. **Running `docker compose up -d --build gateway` directly BEFORE copying files out of `nalanda_gateway` would orphan those files when the old container is replaced.** Follow Section 10 step-by-step.
2. **Docker Build/Container Runtime Not Locally Verified (MEDIUM):** Docker Desktop is not installed on the local Windows machine; `docker compose config` and container startup must be verified once on the VPS or Docker staging host.
3. **MongoDB Not Bundled in `docker-compose.yml` (MEDIUM — Deferred):** `Expense` and `ExpenseCategory` depend on external/local MongoDB (`MONGODB_URL` / `MONGO_URL`); ensure VPS `.env`/host MongoDB backup runs alongside PostgreSQL & volume backups.
4. **Startup `prisma db push --accept-data-loss` (`server.js:227`) (HIGH — Tracked for Phase 3B.6):** Unchanged in Phase 3B.2 per strict scope boundary; still runs on non-localhost startup and should be removed/hardened in Phase 3B.6.
5. **Dual Non-Atomic `writeFile` & Empty-School Test Limitation (MEDIUM — Tracked for Phase 3B.3–3B.7):** `feesStore`, `previousBalanceStore`, and `promotionStore` still use debounced non-atomic writes (addressable in Phase 3B.3/3B.4), and local DB currently has 0 students/teachers.

---

## 10. Production Migration Instructions (VPS `nalanda.qelvora.in` — PENDING APPROVAL)

> **STOP — DO NOT RUN ON VPS UNTIL PHASE 3B.2 IS APPROVED AND A MAINTENANCE WINDOW IS SCHEDULED.**

Because the live `nalanda_gateway` container on the VPS currently holds runtime files inside its unmounted writable layer (`/app/src/db/*.json*` and `/app/uploads/`), you **MUST extract and verify them BEFORE replacing the container**:

### Step 1 — Pre-Migration Full Backups (Run While Old Gateway Is Healthy)
```bash
mkdir -p /opt/nalanda-backups/pre_3b2_$(date +%F_%H%M%S)
cd /opt/nalanda-backups/pre_3b2_*

# 1. Native PostgreSQL custom-format backup (NO -t flag!)
docker exec nalanda_postgres pg_dump -U postgres -F c -Z 6 -d qelvora_school_crm > nalanda_pg.dump

# 2. Extract live JSON stores & security state from running container
mkdir -p container_json container_uploads
docker cp nalanda_gateway:/app/src/db/feesData.json ./container_json/ 2>/dev/null || true
docker cp nalanda_gateway:/app/src/db/previousBalanceData.json ./container_json/ 2>/dev/null || true
docker cp nalanda_gateway:/app/src/db/promotionData.json ./container_json/ 2>/dev/null || true
docker cp nalanda_gateway:/app/src/db/aiSettingsData.json ./container_json/ 2>/dev/null || true
docker cp nalanda_gateway:/app/src/db/securityStateData.json ./container_json/ 2>/dev/null || true
docker cp nalanda_gateway:/app/src/db/securityStateData.json.bak ./container_json/ 2>/dev/null || true

# 3. Extract all live uploaded documents
docker cp nalanda_gateway:/app/uploads/. ./container_uploads/

# 4. Record pre-migration file counts & SHA-256 checksums
sha256sum nalanda_pg.dump ./container_json/* > SHA256SUMS_PRE.txt
find ./container_uploads -type f | sort | xargs -r sha256sum >> SHA256SUMS_PRE.txt
ls -lh ./container_json && find ./container_uploads -type f | wc -l
```

### Step 2 — Pull Code & Pre-Populate Named Volumes Before Replacing Gateway
```bash
cd /opt/nalanda-erp
git pull origin main
docker compose -p nalanda -f docker-compose.yml config >/dev/null

# Pre-create the exact Compose-prefixed named volumes and copy extracted VPS data into them
docker volume create nalanda_nalanda_gateway_json_db
docker volume create nalanda_nalanda_gateway_uploads

BACKUP_DIR=$(ls -td /opt/nalanda-backups/pre_3b2_* | head -n1)

docker run --rm -v nalanda_nalanda_gateway_json_db:/dst -v "$BACKUP_DIR/container_json":/src:ro alpine \
  sh -c 'cp -a /src/. /dst/ && ls -la /dst'

docker run --rm -v nalanda_nalanda_gateway_uploads:/dst -v "$BACKUP_DIR/container_uploads":/src:ro alpine \
  sh -c 'cp -a /src/. /dst/ && find /dst -type f | wc -l'
```

### Step 3 — Rebuild & Start Gateway ONLY (Do Not Recreate Postgres/Redis Volumes)
```bash
cd /opt/nalanda-erp
docker compose -p nalanda -f docker-compose.yml up -d --build gateway
```

### Step 4 — Post-Migration Verification Inside New `nalanda_gateway` Container
```bash
# Confirm startup initialization log & mounts
docker logs --tail=30 nalanda_gateway
docker inspect nalanda_gateway --format '{{json .Mounts}}'

# Verify SHA-256 hashes inside /app/persistent-db and /app/uploads match SHA256SUMS_PRE.txt
docker exec nalanda_gateway sh -c 'sha256sum /app/persistent-db/*.json*'
docker exec nalanda_gateway sh -c 'find /app/uploads -type f | sort | xargs -r sha256sum'

# Verify health endpoint & existing PostgreSQL data unchanged
curl -sf http://127.0.0.1:3950/api/health
```

### Rollback Instructions
1. If any hash or startup check fails: stop the updated gateway (`docker compose -p nalanda -f docker-compose.yml stop gateway`), check out the prior git commit (`git checkout <previous_sha>`), and rebuild (`docker compose -p nalanda -f docker-compose.yml up -d --build gateway`), restoring `container_json/*` back if needed from `$BACKUP_DIR`.
2. Do **not** run `docker compose down -v` (which deletes named volumes).
