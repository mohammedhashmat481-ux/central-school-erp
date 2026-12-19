# QELVORA SCHOOL ERP — PHASE 3B.1 INITIAL BACKUP & RESTORE SAFETY REPORT

**Project:** QELVORA School ERP (Existing Single-School Architecture — `dev_inkedu-main`)  
**Phase:** Phase 3B.1 — Initial Backup and Restore Safety  
**Date:** 2026-12-19  
**Scope & Safety Compliance:**
- Completed local PostgreSQL 18.4 client provisioning, local native full-stack backup, and isolated temporary-database restore verification.
- **Zero connections or modifications were made to the live production VPS (`nalanda.qelvora.in`).**
- **Zero Prisma migrations, `db push`, `ALTER`, `DELETE`, `TRUNCATE`, or `--accept-data-loss` commands were executed.**
- **Zero working database records, JSON data files, or application source files were modified.**

---

## 1. Environment Separation: Local Workstation vs. Production VPS

A successful local backup proves that the backup/restore scripts and verification pipeline work, **but it does NOT protect live production school data**. The two environments are strictly separate:

| Dimension | Local Windows Development Environment | Live Production VPS (`nalanda.qelvora.in`) |
|---|---|---|
| **Host / Isolation** | Local Windows workstation (`dev_inkedu-main`) | VPS running `/opt/nalanda-erp` Docker Compose project (`-p nalanda`), co-hosted with unrelated apps (`novaleadnexa.in`, PM2 apps) |
| **PostgreSQL Server** | Embedded PostgreSQL **18.4** (`127.0.0.1:5436`, DB `qelvora_school_crm`, dir `services/gateway/.postgres-school-data/`) | Containerized `postgres:16-alpine` (`nalanda_postgres`, port internal `5432`, volume `nalanda_postgres_data`) |
| **Compatible `pg_dump` / `pg_restore`** | Official EDB PostgreSQL **18.4** client binaries installed at `C:\Users\ASUS\.qelvora-tools\pg18\bin\` | Bundled PostgreSQL **16** `pg_dump` / `pg_restore` inside `nalanda_postgres` container |
| **MongoDB (Expenses)** | Local Windows service `MongoDB` (`Server 8.3`, `127.0.0.1:27017`, DB `qelvora_school_crm_db`) + `mongodump`/`mongorestore` (`Tools 100`) | **Not defined in `docker-compose.yml`**; either uses host/external `MONGODB_URL` or is inactive unless configured |
| **JSON Stores & Uploads Location** | Local workspace: `services/gateway/src/db/*.json*` & `services/gateway/uploads/` | Inside `nalanda_gateway` container overlay filesystem (`/app/src/db/`, `/app/uploads/`) until Phase 3B.2 adds persistent volumes |
| **Current Data Status** | Clean baseline dev DB (`users: 1`, `roles: 5`, `classes: 13`, `feedback: 8`, `students: 0`, `teachers: 0`) | Live production school data (students, teachers, notices, fees, exams, uploads) — **untouched during Phase 3B.1** |

---

## 2. Compatible PostgreSQL 18.4 Client Provisioning (No Version Mismatch Workarounds)

In Phase 3A, Windows host `D:\Program Files\PostgreSQL\17\bin\pg_dump.exe` (`v17.12`) aborted with `server version mismatch` against embedded PostgreSQL `18.4`, and `@embedded-postgres` bundles no `pg_dump`/`pg_restore`.

In Phase 3B.1, without modifying `D:\Program Files\PostgreSQL\17` or the working database:
- Downloaded official EnterpriseDB PostgreSQL 18.4 Windows x64 binaries (`https://get.enterprisedb.com/postgresql/postgresql-18.4-1-windows-x64-binaries.zip`, `337,444,127` bytes).
- Extracted `68` binary/DLL files to `C:\Users\ASUS\.qelvora-tools\pg18\bin\` and deleted the temporary zip archive.
- Verified exact version parity:
  - `pg_dump (PostgreSQL) 18.4`
  - `pg_restore (PostgreSQL) 18.4`
  - `psql (PostgreSQL) 18.4`
- Started local embedded PostgreSQL `18.4` directly via `embedded-postgres` (`pg.start()`) on `127.0.0.1:5436` **without** invoking `startPostgresDb.js` or `prisma db push`.

---

## 3. Local Full-Stack Native Backup Evidence

All local backups were written to a dedicated timestamped directory outside the repository:  
`C:\Users\ASUS\.gemini\antigravity\brain\92ef65ca-9543-446d-8e02-70a74100f763\backups\phase3b1_local_verified_2026-12-19T10-03-10\`

### 3.1 Exact Local Backup Commands Executed
1. **PostgreSQL Custom Compressed Format (`pg_dump -Fc -Z 6`):**
   ```powershell
   & "C:\Users\ASUS\.qelvora-tools\pg18\bin\pg_dump.exe" -h 127.0.0.1 -p 5436 -U postgres -w -F c -Z 6 -f "...\postgres\qelvora_school_crm.dump" qelvora_school_crm
   ```
2. **PostgreSQL Schema-Only (`pg_dump -s`):**
   ```powershell
   & "C:\Users\ASUS\.qelvora-tools\pg18\bin\pg_dump.exe" -h 127.0.0.1 -p 5436 -U postgres -w -s -f "...\postgres\qelvora_school_crm_schema.sql" qelvora_school_crm
   ```
3. **PostgreSQL Data-Only (`pg_dump -a -Fc`):**
   ```powershell
   & "C:\Users\ASUS\.qelvora-tools\pg18\bin\pg_dump.exe" -h 127.0.0.1 -p 5436 -U postgres -w -a -F c -f "...\postgres\qelvora_school_crm_data.dump" qelvora_school_crm
   ```
4. **PostgreSQL Archive Integrity TOC Check (`pg_restore --list`):**
   ```powershell
   & "C:\Users\ASUS\.qelvora-tools\pg18\bin\pg_restore.exe" --list "...\postgres\qelvora_school_crm.dump"
   ```
   - Verified `330` archive TOC lines cleanly (`exit code 0`).
5. **MongoDB Native Backup (`mongodump`):**
   ```powershell
   & "C:\Program Files\MongoDB\Tools\100\bin\mongodump.exe" --host 127.0.0.1 --port 27017 --db qelvora_school_crm_db --out "...\mongodb"
   ```
   - Dumped `qelvora_school_crm_db.expenses` (`0` docs + metadata) and `qelvora_school_crm_db.expensecategories` (`0` docs + metadata), `exit code 0`.
6. **JSON Data Stores & Disk Uploads:**
   - Copied all files from `services/gateway/src/db/*.json*` and `services/gateway/uploads/*` with SHA-256 verification.

### 3.2 Local Backup Artifact Manifest

| Backup Layer | Artifact Path (Relative to Backup Root) | Size (Bytes) | SHA-256 (Prefix) | Status |
|---|---|---:|---|---|
| **Pre-Backup Manifest** | `pre_backup_counts.json` | 1,633 | `66E4FDB880E53C67` | Verified |
| **PostgreSQL Custom** | `postgres\qelvora_school_crm.dump` | 142,492 | `CAA100ACEBCBDC29` | Verified |
| **PostgreSQL Schema SQL** | `postgres\qelvora_school_crm_schema.sql` | 86,656 | `0E14A786F49A79ED` | Verified |
| **PostgreSQL Data Only** | `postgres\qelvora_school_crm_data.dump` | 24,886 | `84641F8DA3D9C5CB` | Verified |
| **PostgreSQL TOC** | `postgres\restore_toc.txt` | 22,369 | `A222CB6C473F4434` | Verified (330 lines) |
| **MongoDB BSON + Meta** | `mongodb\qelvora_school_crm_db\{expenses,expensecategories}.{bson,metadata.json}` + `prelude.json` | 2,341 total | Recorded | Verified |
| **JSON Stores (6 files)** | `json_stores\{aiSettingsData,feesData,previousBalanceData,promotionData,securityStateData}.json` + `.bak` | 150,564 total | Recorded (`6F3BB9DBE846A74C` on state & `.bak`) | Verified |
| **Uploaded Files (4 files)** | `uploads\online_exams\1797595639201_E2E_1797595638369_physics.pdf`, `uploads\resources\*.pdf` (3 PDFs) | 11,534 total | Recorded | Verified |

*(Environment variable names were inventoried in Phase 3A; raw `.env` secret values are intentionally omitted from backup reports.)*

---

## 4. Isolated Temporary-Database Restore Verification Results

Restore verification was executed **strictly against isolated temporary databases** (`qelvora_restore_verify_tmp` on PostgreSQL and `qelvora_restore_verify_mongo` on MongoDB), then both temporary databases were dropped cleanly at completion.

### 4.1 Commands Executed
- PostgreSQL isolated restore:
  ```powershell
  & "$pgBin\psql.exe" -h 127.0.0.1 -p 5436 -U postgres -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS qelvora_restore_verify_tmp;" -c "CREATE DATABASE qelvora_restore_verify_tmp;"
  & "$pgBin\pg_restore.exe" -h 127.0.0.1 -p 5436 -U postgres -w -d qelvora_restore_verify_tmp --no-owner --no-privileges --exit-on-error "...\postgres\qelvora_school_crm.dump"
  ```
- MongoDB isolated restore:
  ```powershell
  & "$mongoBin\mongorestore.exe" --host 127.0.0.1 --port 27017 --drop --nsFrom="qelvora_school_crm_db.*" --nsTo="qelvora_restore_verify_mongo.*" "...\mongodb"
  ```

### 4.2 Observed Verification Output
```json
{
  "schemaMatch": true,
  "preCounts": { "tables": 53, "indexes": 190, "fks": 19 },
  "postCounts": { "tables": 53, "indexes": 190, "fks": 19 },
  "countMismatches": [],
  "sequencesCount": 0,
  "fkRulesCount": 19,
  "schoolSettingsRestored": "Qelvora School",
  "adminUserRestored": {
    "id": "b8cb6f3b-45fd-4673-8051-387779f30cc5",
    "email": "admin@school.edu",
    "role": "admin",
    "isActive": true
  },
  "rolesRestoredCount": 5,
  "securityStateStatus": { "mode": "primary_ok", "corruptedRecovered": false },
  "mongoRestoredTemp": {
    "expenses": { "count": 0, "indexes": 13 },
    "expensecategories": { "count": 0, "indexes": 4 }
  }
}
```
- **Schema & Constraints:** Restored `53/53` tables, `190/190` indexes, and `19/19` foreign-key constraints cleanly (`--exit-on-error` returned `0`).
- **Row Counts:** `countMismatches: []` across all 53 tables (`AttendanceRuleSettings: 1`, `Class: 13`, `Role: 5`, `SchoolSettings: 1`, `TeacherFeedback: 8`, `User: 1`, and `0` in remaining 47 tables).
- **Sequences:** `0` PostgreSQL serial sequences (`UUID` PKs confirmed).
- **Security State Consistency:** `createSecurityStateStore` loaded the backed-up `securityStateData.json` + `.bak` with `mode: "primary_ok"`, SHA-256 checksum valid.
- **Working Database Untouched:** Post-verification query on `qelvora_school_crm` confirmed exact pre-backup baseline counts (`53` tables, `190` indexes, `19` FKs, identical non-zero counts).

---

## 5. Status Summary: Succeeded, Failed, Pending

| Item | Status | Notes |
|---|---|---|
| Obtain PG 18.4 native client (`pg_dump`, `pg_restore`, `psql`) | **SUCCEEDED** | Exact version `18.4` match to embedded Postgres; isolated in `C:\Users\ASUS\.qelvora-tools\pg18\bin` |
| Local native PostgreSQL custom/schema/data backups + TOC check | **SUCCEEDED** | `142,492`-byte custom dump verified (`330` TOC entries) |
| Local native MongoDB `mongodump` backup | **SUCCEEDED** | `qelvora_school_crm_db` dumped (`0` docs, all indexes captured in metadata) |
| Local JSON stores & `uploads/` backup + SHA-256 manifest | **SUCCEEDED** | All 6 JSON files & 4 upload files captured |
| Local isolated temporary-DB restore (`qelvora_restore_verify_tmp` & Mongo temp DB) | **SUCCEEDED** | 100% schema/index/FK/row/security-state match; temp DBs dropped cleanly |
| **Live Production VPS (`nalanda.qelvora.in`) backup & isolated restore** | **PENDING (User Execution / Phase 3B Approval)** | Strictly untouched in Phase 3B.1; requires explicit authorization + VPS backup procedure below before any Phase 3B.2+ deployment |

---

## 6. Production VPS (`nalanda.qelvora.in`) Backup & Restore Plan (For Approval)

> [!CAUTION]
> **Critical Pre-Phase-3B.2 Warning for Production VPS:**
> In the current production `docker-compose.yml`, `nalanda_gateway` does **NOT** have persistent volume mounts for `/app/src/db` or `/app/uploads`. Any live fees (`feesData.json`), previous balances (`previousBalanceData.json`), promotions (`promotionData.json`), AI settings (`aiSettingsData.json`), runtime security state (`securityStateData.json*`), or uploaded files (`uploads/*`) currently live **inside the running `nalanda_gateway` container overlay filesystem**.
> **NEVER run `docker compose -p nalanda down` or `up -d --build gateway` before copying those container directories out first!**

### Step A — Pre-Change Read-Only VPS Backup Sequence (Isolated to `-p nalanda` Only)
Do **not** touch host Nginx sites of other apps, PM2 processes, or shared OS databases outside `nalanda`:
1. Create an isolated backup folder on VPS (e.g. `/var/backups/nalanda-erp/pre_phase3b_$(date +%F_%H%M%S)` with `chmod 700`).
2. **Extract live JSON stores & uploads directly from the running `nalanda_gateway` container BEFORE stopping anything:**
   - `docker cp nalanda_gateway:/app/src/db "$BK_DIR/container_json_db"`
   - `docker cp nalanda_gateway:/app/uploads "$BK_DIR/container_uploads"`
   - Also check `/opt/nalanda-erp/services/gateway/src/db` & `/opt/nalanda-erp/services/gateway/uploads` on host for comparison (without overwriting container exports).
3. **Create native PostgreSQL custom-format dump (`pg_dump` v16 inside `nalanda_postgres`):**
   - `docker exec -t nalanda_postgres pg_dump -U postgres -F c -Z 6 -d qelvora_school_crm > "$BK_DIR/nalanda_pg.dump"`
   - `docker exec -t nalanda_postgres pg_dump -U postgres -s -d qelvora_school_crm > "$BK_DIR/nalanda_pg_schema.sql"`
   - Verify archive readability immediately: `docker exec -i nalanda_postgres pg_restore --list < "$BK_DIR/nalanda_pg.dump" > "$BK_DIR/nalanda_pg_toc.txt"`
4. **Verify MongoDB (Expenses) on VPS:**
   - Read-only check whether `.env` sets `MONGODB_URL`/`MONGO_URL` or if host MongoDB is used (`mongosh` / `mongodump` read-only check). If used by Nalanda (`qelvora_school_crm_db` only), capture `mongodump --db qelvora_school_crm_db --out "$BK_DIR/mongodb"`.
5. **Preserve VPS `.env` safely (root-only `600`, never committed to Git):**
   - `cp /opt/nalanda-erp/.env "$BK_DIR/env.backup" && chmod 600 "$BK_DIR/env.backup"`
6. **Generate SHA-256 verification file (`sha256sum`)** across every backup file and store an encrypted off-VPS copy (user's local machine / S3 / cold storage).

### Step B — VPS Isolated Restore Verification (Before Modifying Anything Live)
Verify the VPS backup **without interrupting live `qelvora_school_crm`**:
1. Create a temporary database inside `nalanda_postgres`: `docker exec -it nalanda_postgres psql -U postgres -c "CREATE DATABASE qelvora_vps_restore_verify;"`
2. Restore `"$BK_DIR/nalanda_pg.dump"` into `qelvora_vps_restore_verify` (`--no-owner --no-privileges --exit-on-error`).
3. Verify row counts of critical tables (`"User"`, `"Student"`, `"Teacher"`, `"Class"`, `"ExamMarks"`, `"OnlineExam"`, `"OnlineExamAttempt"`, `"StudentAttendance"`, `"SecurityAuditLog"`), FK count, index count, and JSON store contents (`feesData.json`, `promotionData.json`, `securityStateData.json` SHA-256 checksum).
4. Drop the temporary verification DB: `docker exec -it nalanda_postgres psql -U postgres -c "DROP DATABASE qelvora_vps_restore_verify;"`

### Step C — Production Rollback Readiness
If a future deployment (e.g. Phase 3B.2 Docker volume mount rollout) fails:
1. Restore container JSON/upload files into the mounted persistent volume path from `"$BK_DIR/container_json_db"` and `"$BK_DIR/container_uploads"`.
2. Only if DB rollback is required: stop `gateway`, restore `nalanda_pg.dump` cleanly via `pg_restore --clean --if-exists` into `qelvora_school_crm` (and rotate `JWT_SECRET` or bump `globalRevokedBeforeMs` in `securityStateData.json` so rolled-back revoked tokens remain rejected), then restart `nalanda` only (`docker compose -p nalanda up -d`).

---

## Next Step
Phase 3B.1 is complete and paused here. **Phase 3B.2 (Persistent Storage and Docker Data Protection)** has **NOT** been started. Please review this report and confirm when you authorize Phase 3B.2 (and after you run/confirm your VPS pre-change backup before any future live deployment).
