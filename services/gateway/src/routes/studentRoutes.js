import express from 'express';
import path from 'path';
import multer from 'multer';
import * as XLSX from 'xlsx';
import bcrypt from 'bcryptjs';
import { randomUUID, randomBytes } from 'crypto';
import { prisma, formatLegacyId } from '../db/prisma.js';
import { protect, authorize, hasRole } from '../middleware/authMiddleware.js';
import { markPasswordResetRequired } from '../db/securityStateStore.js';
import { promotionStore } from '../db/promotionStore.js';
import cache from '../lib/cache.js';

function generateTemporaryStudentPassword() {
  return `Std#${randomBytes(5).toString('base64url')}`;
}

function buildStudentLoginEmail(studentName, rollNumber, studentId, standard, section, usedEmailsSet) {
  const words = String(studentName || '')
    .trim()
    .split(/\s+/)
    .map(w => w.replace(/[^a-zA-Z0-9]/g, '').toLowerCase())
    .filter(Boolean);
  const nameSlug = (words.length > 0 ? words[words.length - 1] : 'student') || 'student';

  const rollSlug = String(rollNumber || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  const admSlug = String(studentId || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  const numPart = rollSlug || (admSlug ? admSlug.slice(-4) : '1');

  let candidate = `${nameSlug}${numPart}@gmail.com`;
  if (usedEmailsSet.has(candidate)) {
    const stdSlug = String(standard || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    const secSlug = String(section || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    const classCandidate = `${nameSlug}${numPart}.${stdSlug}${secSlug}@gmail.com`;
    if (stdSlug && !usedEmailsSet.has(classCandidate)) {
      candidate = classCandidate;
    } else if (admSlug && !usedEmailsSet.has(`${nameSlug}${numPart}.${admSlug}@gmail.com`)) {
      candidate = `${nameSlug}${numPart}.${admSlug}@gmail.com`;
    } else {
      let counter = 2;
      while (usedEmailsSet.has(`${nameSlug}${numPart}_${counter}@gmail.com`)) {
        counter += 1;
      }
      candidate = `${nameSlug}${numPart}_${counter}@gmail.com`;
    }
  }

  usedEmailsSet.add(candidate);
  return candidate;
}

async function provisionStudentUserAccounts(studentsList, { db = prisma, deferSecurityState = false, pendingResetUserIds = null } = {}) {
  const unlinked = (studentsList || []).filter(s => s && !s.userId);
  if (unlinked.length === 0) return [];

  const existingUsers = await db.user.findMany({
    select: { email: true }
  });
  const usedEmailsSet = new Set(
    existingUsers.map(u => String(u.email || '').toLowerCase().trim()).filter(Boolean)
  );

  const usersToCreate = [];
  const studentLinks = [];
  const generatedCredentials = [];

  for (const s of unlinked) {
    const loginEmail = buildStudentLoginEmail(
      s.name,
      s.rollNumber,
      s.studentId,
      s.standard,
      s.section,
      usedEmailsSet
    );
    const tempPassword = generateTemporaryStudentPassword();
    const passwordHash = await bcrypt.hash(tempPassword, 10);
    const userId = randomUUID();
    usersToCreate.push({
      id: userId,
      name: s.name,
      email: loginEmail,
      phone: null,
      password_hash: passwordHash,
      plain_password: null,
      role: 'student',
      skip_face: true,
      skip_location: true,
      isActive: true
    });
    if (deferSecurityState && Array.isArray(pendingResetUserIds)) {
      pendingResetUserIds.push(userId);
    } else {
      markPasswordResetRequired(userId);
    }
    studentLinks.push({
      studentDbId: s.id,
      userId,
      emailToSet: s.email && String(s.email).trim() ? undefined : loginEmail
    });
    generatedCredentials.push({
      studentId: s.studentId,
      name: s.name,
      standard: s.standard,
      section: s.section,
      rollNumber: s.rollNumber || '',
      loginEmail,
      temporaryPassword: tempPassword,
      mustChangePassword: true
    });
  }

  const CREATE_CHUNK = 500;
  for (let i = 0; i < usersToCreate.length; i += CREATE_CHUNK) {
    await db.user.createMany({
      data: usersToCreate.slice(i, i + CREATE_CHUNK),
      skipDuplicates: true
    });
  }

  const LINK_CONCURRENCY = 50;
  for (let i = 0; i < studentLinks.length; i += LINK_CONCURRENCY) {
    const chunk = studentLinks.slice(i, i + LINK_CONCURRENCY);
    await Promise.all(
      chunk.map(link =>
        db.student.update({
          where: { id: link.studentDbId },
          data: {
            userId: link.userId,
            ...(link.emailToSet ? { email: link.emailToSet } : {})
          }
        })
      )
    );
  }

  return generatedCredentials;
}

const router = express.Router();

const ALLOWED_BULK_EXTENSIONS = new Set(['.xlsx', '.xls', '.csv']);
const ALLOWED_BULK_MIMES = new Set([
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'text/csv',
  'application/csv',
  'application/octet-stream'
]);

// In-memory multer storage for bulk spreadsheet uploads (strict extension & size validation)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();
    if (!ALLOWED_BULK_EXTENSIONS.has(ext) || (mime && !ALLOWED_BULK_MIMES.has(mime))) {
      return cb(new Error('Invalid file format. Only .xlsx, .xls, and .csv spreadsheets are permitted.'));
    }
    cb(null, true);
  }
});

const handleBulkUploadMiddleware = (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ status: false, message: err.message || 'Invalid upload file' });
    }
    next();
  });
};

// Helper to format student fields for legacy contract compatibility
function formatStudentItem(s) {
  if (!s) return s;
  const legacy = formatLegacyId(s);
  return {
    ...legacy,
    satsNumber: s.satsNumber || '',
    admissionNumber: s.studentId || legacy.admissionNumber,
    studentId: s.studentId || legacy.admissionNumber,
    parentContact: s.parentPhone || legacy.parentContact,
    phone: s.phone || s.parentPhone || '',
    parentWhatsapp: s.parentWhatsapp || '',
    bloodGroup: s.bloodGroup || '',
    category: s.category || 'General',
    religion: s.religion || '',
    motherTongue: s.motherTongue || '',
    nationality: s.nationality || 'Indian',
    academicYear: s.academicYear || '2026-2027',
    studentStatus: s.studentStatus || (s.leftSchoolStatus ? 'Transferred' : 'Active'),
    fatherName: s.fatherName || '',
    fatherOccupation: s.fatherOccupation || '',
    motherName: s.motherName || '',
    motherOccupation: s.motherOccupation || '',
    guardianName: s.guardianName || '',
    guardianRelation: s.guardianRelation || '',
    emergencyContact: s.emergencyContact || '',
    address: s.address || '',
    city: s.city || '',
    state: s.state || '',
    pincode: s.pincode || '',
    previousSchool: s.previousSchool || '',
    previousClass: s.previousClass || '',
    medicalNotes: s.medicalNotes || '',
    allergies: s.allergies || '',
    transportRequired: Boolean(s.transportRequired),
    transportRoute: s.transportRoute || '',
    hostelRequired: Boolean(s.hostelRequired),
    leftSchoolStatus: Boolean(s.leftSchoolStatus)
  };
}

// Convert DD/MM/YYYY, DD-MM-YYYY, or Excel numeric serial dates to standard YYYY-MM-DD
function parseIndianOrIsoDate(dateVal) {
  if (!dateVal) return null;
  const s = String(dateVal).trim();
  if (/^\d{4,5}$/.test(s)) {
    try {
      const parsedExcel = XLSX.SSF.parse_date_code(parseInt(s, 10));
      if (parsedExcel) {
        return `${parsedExcel.y}-${String(parsedExcel.m).padStart(2, '0')}-${String(parsedExcel.d).padStart(2, '0')}`;
      }
    } catch (_) {}
  }
  const dmyMatch = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})$/);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
  }
  const ymdMatch = s.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})$/);
  if (ymdMatch) {
    return `${ymdMatch[1]}-${ymdMatch[2].padStart(2, '0')}-${ymdMatch[3].padStart(2, '0')}`;
  }
  return s;
}

// Standardize class standard naming (e.g. 10 -> '10th', '10th' -> '10th', 'NURSERY' -> 'Nursery', '1st PUC Commerce' -> '11th Commerce')
function normalizeStandard(val) {
  if (!val) return '';
  const s = String(val).trim().replace(/^(class|grade|std\.?)\s+/i, '').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
  const lower = s.toLowerCase();
  if (['nursery', 'nur'].includes(lower)) return 'Nursery';
  if (['lkg', 'l.k.g.'].includes(lower)) return 'LKG';
  if (['ukg', 'u.k.g.'].includes(lower)) return 'UKG';

  // Detect 11th / 12th with stream (e.g. "12th Science", "12 comm", "11th Arts", "1st PUC Commerce", "I PU Science", "PU-1 Science")
  const streamMatch = lower.match(/^(11|12|1st\s*puc?|2nd\s*puc?|i\s*puc?|ii\s*puc?|pu[\s\-_]*(?:1|2|i|ii)|xi|xii)(?:st|nd|rd|th)?[\s\-_/]+(sci(?:ence)?|comm(?:erce)?|com|arts?|humanities)(?:\b.*)?$/i);
  if (streamMatch) {
    const rawNum = streamMatch[1].toLowerCase().replace(/\s+/g, '');
    const isEleventh = rawNum.includes('11') || rawNum.includes('1st') || rawNum === 'ipuc' || rawNum === 'ipu' || rawNum === 'pu1' || rawNum === 'pu-1' || rawNum === 'pui' || rawNum === 'pu-i' || rawNum === 'xi';
    const num = isEleventh ? '11th' : '12th';
    const rawStream = streamMatch[2].toLowerCase();
    const stream = rawStream.startsWith('sci') ? 'Science' : rawStream.startsWith('com') ? 'Commerce' : 'Arts';
    return `${num} ${stream}`;
  }

  // Standalone 11th / 1st PUC / I PU / XI and 12th / 2nd PUC / II PU / XII
  if (/^(1st\s*puc?|i\s*puc?|pu[\s\-_]*(?:1|i)|xi)$/i.test(lower)) return '11th';
  if (/^(2nd\s*puc?|ii\s*puc?|pu[\s\-_]*(?:2|ii)|xii)$/i.test(lower)) return '12th';

  const numMatch = s.match(/^(\d+)(st|nd|rd|th)?$/i);
  if (numMatch) {
    const n = parseInt(numMatch[1], 10);
    const suffix = (n === 1) ? '1st' : (n === 2) ? '2nd' : (n === 3) ? '3rd' : `${n}th`;
    return suffix;
  }
  return s;
}

const STREAM_COMBO_MAP = {
  PCMB: 'Science',
  PCMC: 'Science',
  PCMCS: 'Science',
  PCME: 'Science',
  PCMS: 'Science',
  PCB: 'Science',
  PCM: 'Science',
  CEBA: 'Commerce',
  CSBA: 'Commerce',
  SEBA: 'Commerce',
  HEBA: 'Commerce',
  MEBA: 'Commerce',
  PEBA: 'Commerce',
  HEPS: 'Arts',
  HEPP: 'Arts',
  HEGS: 'Arts'
};

function normalizeStreamLabel(val) {
  const lower = String(val || '').trim().toLowerCase();
  if (!lower) return '';
  if (lower.startsWith('sci')) return 'Science';
  if (lower.startsWith('comm')) return 'Commerce';
  if (lower.startsWith('art') || lower.startsWith('hum')) return 'Arts';
  return String(val).trim();
}

// Smart worksheet parser: auto-detects the actual header row even if title banners or blank rows precede it
function parseWorksheetSmart(worksheet) {
  const matrix = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' });
  if (!matrix || matrix.length === 0) return [];

  const HEADER_HINTS = [
    'name', 'student', 'class', 'standard', 'grade', 'admission', 'adm',
    'sats', 'father', 'mother', 'parent', 'phone', 'contact', 'mobile',
    'gender', 'section', 'roll', 'combination', 'stream', 'address', 'dob'
  ];

  let bestRowIdx = 0;
  let bestScore = -1;
  const scanLimit = Math.min(matrix.length, 15);

  for (let r = 0; r < scanLimit; r++) {
    const row = matrix[r];
    if (!Array.isArray(row)) continue;
    let score = 0;
    for (const cell of row) {
      const text = String(cell || '').trim().toLowerCase();
      if (!text || text.length > 50) continue;
      if (HEADER_HINTS.some(h => text.includes(h))) {
        score++;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestRowIdx = r;
    }
  }

  // Fallback to row 0 if no multi-column header row was detected
  const headerIdx = bestScore >= 2 ? bestRowIdx : 0;
  const rawHeaders = (matrix[headerIdx] || []).map((h, idx) => {
    const clean = String(h || '').trim().replace(/\s+/g, ' ');
    return clean || `__EMPTY_${idx}`;
  });

  const result = [];
  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const rowArr = matrix[r];
    if (!Array.isArray(rowArr)) continue;
    const hasData = rowArr.some(cell => cell !== undefined && cell !== null && String(cell).trim() !== '');
    if (!hasData) continue;

    const obj = {};
    for (let c = 0; c < rawHeaders.length; c++) {
      const key = rawHeaders[c];
      if (!key.startsWith('__EMPTY')) {
        obj[key] = rowArr[c] !== undefined && rowArr[c] !== null ? rowArr[c] : '';
      }
    }
    if (Object.keys(obj).length > 0) {
      result.push(obj);
    }
  }
  return result;
}

// Normalizer for row keys from Excel/CSV headers
function normalizeRowData(row) {
  const cleanKey = (str) => String(str || '').toLowerCase().replace(/[\*\(\)\:\_\-\s\/\\\[\]\'\.]/g, '');
  
  const cleanedRowMap = new Map();
  for (const [k, v] of Object.entries(row || {})) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      cleanedRowMap.set(cleanKey(k), String(v).trim());
    }
  }

  const getVal = (...keys) => {
    // 1. Direct match on row
    for (const k of keys) {
      if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') {
        return String(row[k]).trim();
      }
    }
    // 2. Cleaned match
    for (const k of keys) {
      const ck = cleanKey(k);
      if (cleanedRowMap.has(ck)) {
        return cleanedRowMap.get(ck);
      }
    }
    // 3. Substring match (avoid accidentally matching 'previousclass' / 'previousschool' unless requested)
    for (const k of keys) {
      const ck = cleanKey(k);
      for (const [entryKey, entryVal] of cleanedRowMap.entries()) {
        if (!ck.includes('previous') && entryKey.startsWith('previous')) continue;
        if (entryKey.includes(ck) || (ck.length > 3 && ck.includes(entryKey))) {
          return entryVal;
        }
      }
    }
    return '';
  };

  const name = getVal('studentName', 'name', 'student_name', 'Student Name', 'Students Name', 'studentsname', 'Full Name', 'Name of Student');
  const rawStandard = getVal('classStandard', 'standard', 'class', 'Class', 'Standard', 'Class Standard', 'Class & Stream', 'PU Year', 'Std', 'Grade');
  let standard = normalizeStandard(rawStandard);
  const rawStream = getVal('stream', 'Stream', 'Stream (11th/12th)', 'Branch', 'Faculty');
  const rawCombo = getVal('combination', 'Combination', 'Subject Combination', 'Combination (PCMB/CEBA)', 'Subjects', 'Stream Combination');
  const rawSection = getVal('section', 'Section', 'sec');

  const comboClean = rawCombo ? rawCombo.replace(/\s+/g, '').toUpperCase() : '';
  let streamLabel = normalizeStreamLabel(rawStream);
  if (!streamLabel && comboClean && STREAM_COMBO_MAP[comboClean]) {
    streamLabel = STREAM_COMBO_MAP[comboClean];
  }
  if ((standard === '11th' || standard === '12th') && streamLabel) {
    standard = `${standard} ${streamLabel}`;
  }

  let section = rawSection ? rawSection.toUpperCase() : '';
  if (comboClean) {
    if (!section || section === comboClean) {
      section = comboClean;
    } else if (!section.includes(comboClean)) {
      section = `${comboClean}-${section}`;
    }
  }
  const admissionNumber = getVal('admissionNumber', 'studentId', 'admission_no', 'Admission No', 'Admission Number', 'Student ID', 'Roll/Adm No');
  const rollNumber = getVal('rollNumber', 'roll_no', 'Roll No', 'Roll Number', 'Roll');
  const genderRaw = getVal('gender', 'Gender', 'Sex');
  const gender = !genderRaw ? '' : (['f', 'female', 'girl'].includes(genderRaw.toLowerCase()) ? 'Female' : (['m', 'male', 'boy'].includes(genderRaw.toLowerCase()) ? 'Male' : genderRaw));
  const rawDob = getVal('dob', 'DOB', 'dateOfBirth', 'Date of Birth', 'Birth Date');
  const dob = rawDob ? (parseIndianOrIsoDate(rawDob) || rawDob) : '';
  const rawAdmDate = getVal('admissionDate', 'Admission Date', 'Adm Date');
  const admissionDate = parseIndianOrIsoDate(rawAdmDate) || new Date().toISOString().split('T')[0];
  const satsNumber = getVal('satsNumber', 'sats', 'SATS', 'SATS Number', 'SATS No', 'SATS ID', 'sats_no');
  const academicYear = getVal('academicYear', 'Academic Year', 'Session') || '2026-2027';
  const studentStatus = getVal('studentStatus', 'Status', 'Student Status') || 'Active';
  const bloodGroup = getVal('bloodGroup', 'Blood Group', 'Blood', 'BloodGroup');
  const category = getVal('category', 'Category', 'Caste', 'Quota') || 'General';
  const religion = getVal('religion', 'Religion');
  const motherTongue = getVal('motherTongue', 'Mother Tongue', 'Language');
  const nationality = getVal('nationality', 'Nationality') || 'Indian';
  const fatherName = getVal('fatherName', 'Father Name', "Father's Name");
  const fatherOccupation = getVal('fatherOccupation', "Father's Occupation", 'Father Occupation');
  const motherName = getVal('motherName', 'Mother Name', "Mother's Name");
  const motherOccupation = getVal('motherOccupation', "Mother's Occupation", 'Mother Occupation');
  const guardianName = getVal('guardianName', 'Guardian Name', 'Primary Guardian');
  const guardianRelation = getVal('guardianRelation', 'Guardian Relation', 'Relationship');
  const parentName = getVal('parentName', 'Parent Name', 'Guardian Name') || ([fatherName, motherName, guardianName].filter(Boolean).join(' / '));
  const parentPhone = getVal('parentPhone', 'parents contact', 'parent contact', 'parentscontact', 'Parent Mobile', 'Parent Phone', 'Father Phone', 'Mother Phone', 'Mobile', 'Mobile No', 'Contact No', 'phone', 'contact').replace(/\D/g, '');
  const parentWhatsapp = getVal('parentWhatsapp', 'WhatsApp', 'Parent WhatsApp', 'whatsappNumber').replace(/\D/g, '') || '';
  const parentEmail = getVal('parentEmail', 'email', 'Email', 'Parent Email') || null;
  const emergencyContact = getVal('emergencyContact', 'Emergency Contact', 'Emergency Phone');
  const address = getVal('address', 'Address', 'Street', 'Full Address') || null;
  const city = getVal('city', 'City') || null;
  const state = getVal('state', 'State') || null;
  const pincode = getVal('pincode', 'PIN', 'Pin Code', 'Pincode', 'Postal Code') || null;
  const previousSchool = getVal('previousSchool', 'Previous School', 'Last School') || null;
  const previousClass = getVal('previousClass', 'Previous Class') || null;
  const medicalNotes = getVal('medicalNotes', 'Medical Notes', 'Medical') || '';
  const allergies = getVal('allergies', 'Allergies') || '';
  const transportRaw = getVal('transportRequired', 'Transport', 'Transport Required');
  const transportRequired = ['yes', 'true', '1', 'y'].includes(transportRaw.toLowerCase());
  const transportRoute = getVal('transportRoute', 'Transport Route', 'Route', 'Stop') || '';
  const hostelRaw = getVal('hostelRequired', 'Hostel', 'Hostel Required');
  const hostelRequired = ['yes', 'true', '1', 'y'].includes(hostelRaw.toLowerCase());

  return {
    name,
    standard,
    section,
    admissionNumber,
    satsNumber,
    rollNumber,
    gender,
    dob,
    admissionDate,
    academicYear,
    studentStatus,
    bloodGroup,
    category,
    religion,
    motherTongue,
    nationality,
    parentName,
    fatherName,
    fatherOccupation,
    motherName,
    motherOccupation,
    guardianName,
    guardianRelation,
    parentPhone: parentPhone.length >= 10 ? parentPhone.slice(-10) : parentPhone,
    parentWhatsapp: parentWhatsapp.length >= 10 ? parentWhatsapp.slice(-10) : parentWhatsapp,
    parentEmail,
    emergencyContact,
    address,
    city,
    state,
    pincode,
    previousSchool,
    previousClass,
    medicalNotes,
    allergies,
    transportRequired,
    transportRoute,
    hostelRequired
  };
}

// GET /api/students/bulk-template - Download 3-Sheet Excel Template for Bulk Student Upload
router.get('/bulk-template', protect, authorize('admin', 'principal', 'teacher', 'perm:admin_panel'), async (req, res) => {
  try {
    const format = (req.query.format || 'xlsx').toLowerCase();

    // 1. Sheet 1: Instructions & Field Legend
    const instructionsData = [
      { "Section": "General", "Field / Rule": "Overview", "Requirement": "Mandatory", "Format / Examples": "Follow these rules to upload students without errors." },
      { "Section": "Section A", "Field / Rule": "Admission Number", "Requirement": "Required ★", "Format / Examples": "e.g. ADM-2026-001 (Must be unique. Leave blank to auto-generate)" },
      { "Section": "Section A", "Field / Rule": "SATS Number", "Requirement": "Optional ○", "Format / Examples": "9-digit Student Tracking Number (e.g. 102938475)" },
      { "Section": "Section A", "Field / Rule": "Student Name", "Requirement": "Required ★", "Format / Examples": "Full Name (e.g. Aarav Sharma)" },
      { "Section": "Section A", "Field / Rule": "Class Standard", "Requirement": "Required ★", "Format / Examples": "e.g. 1st..10th, 11th Science, 12th Commerce, Nursery, LKG, UKG" },
      { "Section": "Section A", "Field / Rule": "Stream (11th/12th)", "Requirement": "Optional ○", "Format / Examples": "For 11th & 12th: Science, Commerce, or Arts (leave blank for 1st-10th)" },
      { "Section": "Section A", "Field / Rule": "Combination (PCMB/CEBA)", "Requirement": "Optional ○", "Format / Examples": "For 11th & 12th: PCMB, PCMC, CEBA, CSBA, SEBA, HEPS (used as Section/Batch)" },
      { "Section": "Section A", "Field / Rule": "Section", "Requirement": "Optional ○", "Format / Examples": "e.g. A, B, C (Defaults to A if blank; for 11th/12th Combination is used)" },
      { "Section": "Section A", "Field / Rule": "Roll Number", "Requirement": "Optional ○", "Format / Examples": "Numeric or alphanumeric (Unique per class+section)" },
      { "Section": "Section A", "Field / Rule": "Gender", "Requirement": "Required ★", "Format / Examples": "Male, Female, or Other" },
      { "Section": "Section A", "Field / Rule": "Date of Birth", "Requirement": "Required ★", "Format / Examples": "DD/MM/YYYY or YYYY-MM-DD (e.g. 15/05/2012)" },
      { "Section": "Section A", "Field / Rule": "Academic Year", "Requirement": "Optional ○", "Format / Examples": "Defaults to 2026-2027" },
      { "Section": "Section B", "Field / Rule": "Father Name", "Requirement": "Required ★", "Format / Examples": "e.g. Rajesh Sharma" },
      { "Section": "Section B", "Field / Rule": "Mother Name", "Requirement": "Required ★", "Format / Examples": "e.g. Priya Sharma" },
      { "Section": "Section B", "Field / Rule": "Parent Phone", "Requirement": "Required ★", "Format / Examples": "10-digit mobile number (e.g. 9876543210)" },
      { "Section": "Section B", "Field / Rule": "Parent WhatsApp", "Requirement": "Optional ○", "Format / Examples": "10-digit mobile number (If blank, uses Parent Phone)" },
      { "Section": "Section B", "Field / Rule": "Parent Email", "Requirement": "Optional ○", "Format / Examples": "Valid email address (e.g. rajesh@example.com)" },
      { "Section": "Section C", "Field / Rule": "Blood Group", "Requirement": "Optional ○", "Format / Examples": "A+, A-, B+, B-, O+, O-, AB+, AB-" },
      { "Section": "Section C", "Field / Rule": "Category / Quota", "Requirement": "Optional ○", "Format / Examples": "General, RTE, OBC, SC, ST, EWS" },
      { "Section": "Section C", "Field / Rule": "Full Address", "Requirement": "Optional ○", "Format / Examples": "House/Street, City, PIN" },
      { "Section": "Section D", "Field / Rule": "Transport Required", "Requirement": "Optional ○", "Format / Examples": "Yes or No" },
      { "Section": "Section D", "Field / Rule": "Hostel Required", "Requirement": "Optional ○", "Format / Examples": "Yes or No" }
    ];

    // 2. Sheet 2: Clean Blank Import Roster with Columns
    const importColumns = [
      {
        "Admission Number *": "",
        "SATS Number": "",
        "Student Name *": "",
        "Class Standard *": "",
        "Stream (11th/12th)": "",
        "Combination (PCMB/CEBA)": "",
        "Section *": "",
        "Roll Number": "",
        "Gender *": "",
        "Date of Birth * (DD/MM/YYYY)": "",
        "Academic Year": "",
        "Father Name *": "",
        "Mother Name *": "",
        "Parent Phone *": "",
        "Parent WhatsApp": "",
        "Parent Email": "",
        "Blood Group": "",
        "Category": "",
        "Emergency Contact": "",
        "Full Address": "",
        "City": "",
        "State": "",
        "PIN Code": "",
        "Previous School": "",
        "Transport Required (Yes/No)": "",
        "Hostel Required (Yes/No)": ""
      }
    ];

    // 3. Sheet 3: Realistic Sample Records
    const sampleRows = [
      {
        "Admission Number *": "ADM-2026-001",
        "SATS Number": "109823412",
        "Student Name *": "Aarav Sharma",
        "Class Standard *": "10th",
        "Stream (11th/12th)": "",
        "Combination (PCMB/CEBA)": "",
        "Section *": "A",
        "Roll Number": "1",
        "Gender *": "Male",
        "Date of Birth * (DD/MM/YYYY)": "14/05/2010",
        "Academic Year": "2026-2027",
        "Father Name *": "Rajesh Sharma",
        "Mother Name *": "Pooja Sharma",
        "Parent Phone *": "9876543210",
        "Parent WhatsApp": "9876543210",
        "Parent Email": "rajesh.sharma@example.com",
        "Blood Group": "O+",
        "Category": "General",
        "Emergency Contact": "9876543219",
        "Full Address": "Flat 402, Green Valley Apartments",
        "City": "Bengaluru",
        "State": "Karnataka",
        "PIN Code": "560038",
        "Previous School": "St. Joseph Convent",
        "Transport Required (Yes/No)": "Yes",
        "Hostel Required (Yes/No)": "No"
      },
      {
        "Admission Number *": "ADM-2026-002",
        "SATS Number": "109823413",
        "Student Name *": "Ananya Iyer",
        "Class Standard *": "10th",
        "Stream (11th/12th)": "",
        "Combination (PCMB/CEBA)": "",
        "Section *": "A",
        "Roll Number": "2",
        "Gender *": "Female",
        "Date of Birth * (DD/MM/YYYY)": "22/08/2010",
        "Academic Year": "2026-2027",
        "Father Name *": "Venkatesh Iyer",
        "Mother Name *": "Lakshmi Iyer",
        "Parent Phone *": "9876543211",
        "Parent WhatsApp": "9876543211",
        "Parent Email": "venkat.iyer@example.com",
        "Blood Group": "B+",
        "Category": "General",
        "Emergency Contact": "9876543218",
        "Full Address": "12 Lotus Enclave, Indiranagar",
        "City": "Bengaluru",
        "State": "Karnataka",
        "PIN Code": "560038",
        "Previous School": "National Public School",
        "Transport Required (Yes/No)": "No",
        "Hostel Required (Yes/No)": "No"
      },
      {
        "Admission Number *": "ADM-2026-003",
        "SATS Number": "109823414",
        "Student Name *": "Vihaan Patel",
        "Class Standard *": "12th",
        "Stream (11th/12th)": "Science",
        "Combination (PCMB/CEBA)": "PCMB",
        "Section *": "",
        "Roll Number": "1",
        "Gender *": "Male",
        "Date of Birth * (DD/MM/YYYY)": "10/03/2009",
        "Academic Year": "2026-2027",
        "Father Name *": "Ketan Patel",
        "Mother Name *": "Bhavna Patel",
        "Parent Phone *": "9876543212",
        "Parent WhatsApp": "9876543212",
        "Parent Email": "ketan.patel@example.com",
        "Blood Group": "A+",
        "Category": "OBC",
        "Emergency Contact": "9876543217",
        "Full Address": "B-501 Sunrise Towers, Whitefield",
        "City": "Bengaluru",
        "State": "Karnataka",
        "PIN Code": "560066",
        "Previous School": "Delhi Public School",
        "Transport Required (Yes/No)": "Yes",
        "Hostel Required (Yes/No)": "No"
      },
      {
        "Admission Number *": "ADM-2026-004",
        "SATS Number": "109823415",
        "Student Name *": "Meera Nair",
        "Class Standard *": "12th",
        "Stream (11th/12th)": "Commerce",
        "Combination (PCMB/CEBA)": "CEBA",
        "Section *": "",
        "Roll Number": "1",
        "Gender *": "Female",
        "Date of Birth * (DD/MM/YYYY)": "18/07/2009",
        "Academic Year": "2026-2027",
        "Father Name *": "Suresh Nair",
        "Mother Name *": "Kavitha Nair",
        "Parent Phone *": "9876543213",
        "Parent WhatsApp": "9876543213",
        "Parent Email": "suresh.nair@example.com",
        "Blood Group": "O+",
        "Category": "General",
        "Emergency Contact": "9876543216",
        "Full Address": "14 Residency Road",
        "City": "Bengaluru",
        "State": "Karnataka",
        "PIN Code": "560025",
        "Previous School": "Bishop Cotton Girls",
        "Transport Required (Yes/No)": "No",
        "Hostel Required (Yes/No)": "No"
      }
    ];

    const workbook = XLSX.utils.book_new();

    // Sheet 1: Instructions
    const wsInstructions = XLSX.utils.json_to_sheet(instructionsData);
    wsInstructions['!cols'] = [{ wch: 15 }, { wch: 22 }, { wch: 16 }, { wch: 55 }];
    XLSX.utils.book_append_sheet(workbook, wsInstructions, 'Instructions');

    // Sheet 2: Student Import
    const wsImport = XLSX.utils.json_to_sheet(importColumns);
    wsImport['!cols'] = [
      { wch: 20 }, { wch: 16 }, { wch: 24 }, { wch: 16 }, { wch: 10 }, { wch: 14 },
      { wch: 12 }, { wch: 28 }, { wch: 16 }, { wch: 22 }, { wch: 22 }, { wch: 18 },
      { wch: 18 }, { wch: 26 }, { wch: 14 }, { wch: 14 }, { wch: 20 }, { wch: 36 },
      { wch: 16 }, { wch: 16 }, { wch: 12 }, { wch: 25 }, { wch: 26 }, { wch: 24 }
    ];
    XLSX.utils.book_append_sheet(workbook, wsImport, 'Student Import');

    // Sheet 3: Sample Data
    const wsSample = XLSX.utils.json_to_sheet(sampleRows);
    wsSample['!cols'] = wsImport['!cols'];
    XLSX.utils.book_append_sheet(workbook, wsSample, 'Sample Data');

    if (format === 'csv') {
      const csvBuffer = XLSX.write(workbook, { bookType: 'csv', type: 'buffer', sheet: 'Student Import' });
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="School_ERP_Student_Bulk_Upload_Template.csv"');
      return res.send(csvBuffer);
    }

    const xlsxBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'buffer' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="School_ERP_Student_Bulk_Upload_Template.xlsx"');
    return res.send(xlsxBuffer);
  } catch (err) {
    console.error('Error generating template:', err);
    res.status(500).json({ status: false, message: 'Failed to generate template: ' + err.message });
  }
});

// POST /api/students/bulk-upload - High-Performance Batch Upsert for 2,000+ students
// POST /api/students/bulk-upload - Bulk Student Upload
router.post('/bulk-upload', protect, authorize('admin', 'principal', 'teacher', 'perm:admin_panel'), handleBulkUploadMiddleware, async (req, res) => {
  const startTime = Date.now();
  try {
    let rows = [];

    // Support 1: Multipart file upload (Excel / CSV)
    if (req.file && req.file.buffer) {
      const workbook = XLSX.read(req.file.buffer, { type: 'buffer', dense: true, cellDates: false });
      // Smart sheet picking: prioritize 'Student Import', 'Students_Roster', 'Students', 'Student', or non-instruction sheet
      let targetSheetName = workbook.SheetNames.find(s => ['student import', 'students_roster', 'students', 'student'].includes(s.trim().toLowerCase()));
      if (!targetSheetName) {
        targetSheetName = workbook.SheetNames.find(s => !s.toLowerCase().includes('instruction')) || workbook.SheetNames[0];
      }
      if (!targetSheetName) {
        return res.status(400).json({ status: false, message: 'The uploaded spreadsheet is empty.' });
      }
      const worksheet = workbook.Sheets[targetSheetName];
      rows = parseWorksheetSmart(worksheet);
    } 
    // Support 2: JSON payload { students: [...] } or array [...]
    else if (req.body && (Array.isArray(req.body.students) || Array.isArray(req.body))) {
      rows = Array.isArray(req.body.students) ? req.body.students : req.body;
    } else {
      return res.status(400).json({
        status: false,
        message: 'No file or student list provided. Please attach an Excel/CSV file or JSON payload.'
      });
    }

    if (!rows || rows.length === 0) {
      return res.status(400).json({ status: false, message: 'Uploaded file has no data rows.' });
    }

    // Default override standard and section if user specified them in the form
    const isSpecificScope = String(req.body.scope || '').trim().toLowerCase() === 'specific';
    const defaultStandard = normalizeStandard(req.body.standard || req.body.class);
    const defaultSection = req.body.section ? String(req.body.section).trim().toUpperCase() : '';

    const currentYear = new Date().getFullYear();
    const existingStudentList = await prisma.student.findMany({ select: { studentId: true } }).catch(() => []);
    const existingStudentIdSet = new Set(existingStudentList.map(s => s.studentId));
    let nextAdmIndex = existingStudentList.length + 1;

    const validRows = [];
    const errors = [];
    const touchedClasses = new Map(); // standard_section -> { standard, section }
    const assignedIdsInBatch = new Set();
    const parsedFileClassesSet = new Set();
    let overrodeFileClassCount = 0;

    // 1. In-memory parse & validate all rows
    for (let i = 0; i < rows.length; i++) {
      const rowNum = i + 2;
      const parsed = normalizeRowData(rows[i]);

      const finalName = parsed.name;
      if (parsed.standard) parsedFileClassesSet.add(parsed.standard);
      if (isSpecificScope && parsed.standard && defaultStandard && parsed.standard !== defaultStandard) {
        overrodeFileClassCount++;
      }
      const finalStandard = isSpecificScope ? (defaultStandard || parsed.standard) : (parsed.standard || defaultStandard);
      const finalSection = isSpecificScope ? (defaultSection || parsed.section || 'A') : (parsed.section || defaultSection || 'A');

      if (!finalName) {
        errors.push({ row: rowNum, error: 'Student Name is missing' });
        continue;
      }
      if (!finalStandard) {
        errors.push({ row: rowNum, name: finalName, error: 'Class / Standard is missing' });
        continue;
      }

      // Generate unique admission number if missing
      let finalAdmissionNo = parsed.admissionNumber;
      if (!finalAdmissionNo) {
        finalAdmissionNo = `ADM-${currentYear}-${String(nextAdmIndex).padStart(5, '0')}`;
        while (existingStudentIdSet.has(finalAdmissionNo) || assignedIdsInBatch.has(finalAdmissionNo)) {
          nextAdmIndex++;
          finalAdmissionNo = `ADM-${currentYear}-${String(nextAdmIndex).padStart(5, '0')}`;
        }
        nextAdmIndex++;
      }
      assignedIdsInBatch.add(finalAdmissionNo);

      const rollNumber = parsed.rollNumber ? String(parsed.rollNumber).trim() : null;
      const phoneDigits = (parsed.parentPhone || '').replace(/\D/g, '');
      const validPhone = phoneDigits.length >= 10 ? phoneDigits.slice(-10) : '';
      const whatsappDigits = (parsed.parentWhatsapp || '').replace(/\D/g, '');
      const validWhatsapp = whatsappDigits.length >= 10 ? whatsappDigits.slice(-10) : whatsappDigits;

      const studentData = {
        studentId: finalAdmissionNo,
        satsNumber: parsed.satsNumber || '',
        name: finalName,
        standard: finalStandard,
        section: finalSection,
        rollNumber,
        gender: parsed.gender || '',
        dob: parsed.dob || '',
        bloodGroup: parsed.bloodGroup || '',
        category: parsed.category || 'General',
        religion: parsed.religion || '',
        motherTongue: parsed.motherTongue || '',
        nationality: parsed.nationality || 'Indian',
        academicYear: parsed.academicYear || '2026-2027',
        studentStatus: parsed.studentStatus || 'Active',
        parentName: parsed.parentName || '',
        fatherName: parsed.fatherName || '',
        fatherOccupation: parsed.fatherOccupation || '',
        motherName: parsed.motherName || '',
        motherOccupation: parsed.motherOccupation || '',
        guardianName: parsed.guardianName || '',
        guardianRelation: parsed.guardianRelation || '',
        parentPhone: validPhone,
        phone: validPhone,
        parentWhatsapp: validWhatsapp,
        parentEmail: parsed.parentEmail || null,
        emergencyContact: parsed.emergencyContact || '',
        address: parsed.address || null,
        city: parsed.city || '',
        state: parsed.state || '',
        pincode: parsed.pincode || '',
        previousSchool: parsed.previousSchool || '',
        previousClass: parsed.previousClass || '',
        medicalNotes: parsed.medicalNotes || '',
        allergies: parsed.allergies || '',
        transportRequired: Boolean(parsed.transportRequired),
        transportRoute: parsed.transportRoute || '',
        hostelRequired: Boolean(parsed.hostelRequired),
        admissionDate: parsed.admissionDate || new Date().toISOString().split('T')[0]
      };

      validRows.push({ rowNum, studentData });

      // Track class
      const classKey = `${finalStandard}__${finalSection}`;
      if (!touchedClasses.has(classKey)) {
        touchedClasses.set(classKey, { standard: finalStandard, section: finalSection });
      }
    }

    if (validRows.length === 0) {
      return res.status(400).json({
        status: false,
        message: 'No valid student records could be parsed from the file.',
        errors
      });
    }

    // 2. Fetch existing students in ONE batched query
    const candidateIds = validRows.map(vr => vr.studentData.studentId);
    const existingMap = new Map();
    for (let i = 0; i < candidateIds.length; i += 1000) {
      const chunkIds = candidateIds.slice(i, i + 1000);
      const found = await prisma.student.findMany({
        where: { studentId: { in: chunkIds } },
        select: { id: true, studentId: true }
      });
      found.forEach(s => existingMap.set(s.studentId, s.id));
    }

    const toCreate = [];
    const toUpdate = [];

    for (const vr of validRows) {
      const sData = vr.studentData;
      if (existingMap.has(sData.studentId)) {
        toUpdate.push({ id: existingMap.get(sData.studentId), data: sData });
      } else {
        toCreate.push(sData);
      }
    }

    // Validation / Preview Mode check
    const isValidateOnly = req.query.validateOnly === 'true' || req.body.validateOnly === 'true' || req.query.preview === 'true';
    if (isValidateOnly) {
      const classBreakdown = Array.from(touchedClasses.values()).map(cls => {
        const count = validRows.filter(r => r.studentData.standard === cls.standard && r.studentData.section === cls.section).length;
        return { standard: cls.standard, section: cls.section, count };
      });

      return res.json({
        status: true,
        success: true,
        preview: true,
        summary: {
          totalRows: rows.length,
          validCount: validRows.length,
          invalidCount: errors.length,
          toCreateCount: toCreate.length,
          toUpdateCount: toUpdate.length,
          classesDetected: touchedClasses.size,
          parsedFileClasses: Array.from(parsedFileClassesSet),
          overrodeFileClasses: overrodeFileClassCount > 0,
          overrodeFileClassCount,
          classBreakdown,
          sampleValidRows: validRows.slice(0, 8).map(vr => ({
            rowNum: vr.rowNum,
            ...vr.studentData
          })),
          errors: errors.slice(0, 50)
        }
      });
    }

    const pendingResetUserIds = [];
    const { generatedCredentials, classSummary } = await prisma.$transaction(async (tx) => {
      // 3. Ultra-fast bulk insert for new students in chunks of 500
      const CREATE_CHUNK = 500;
      for (let i = 0; i < toCreate.length; i += CREATE_CHUNK) {
        const chunk = toCreate.slice(i, i + CREATE_CHUNK);
        await tx.student.createMany({
          data: chunk,
          skipDuplicates: true
        });
      }

      // 4. Concurrent batch updates for existing students
      const UPDATE_CONCURRENCY = 50;
      for (let i = 0; i < toUpdate.length; i += UPDATE_CONCURRENCY) {
        const chunk = toUpdate.slice(i, i + UPDATE_CONCURRENCY);
        await Promise.all(chunk.map(item => tx.student.update({
          where: { id: item.id },
          data: {
            name: item.data.name,
            standard: item.data.standard,
            section: item.data.section,
            rollNumber: item.data.rollNumber,
            gender: item.data.gender,
            dob: item.data.dob,
            satsNumber: item.data.satsNumber,
            bloodGroup: item.data.bloodGroup,
            category: item.data.category,
            religion: item.data.religion,
            motherTongue: item.data.motherTongue,
            nationality: item.data.nationality,
            academicYear: item.data.academicYear,
            studentStatus: item.data.studentStatus,
            parentName: item.data.parentName,
            fatherName: item.data.fatherName,
            fatherOccupation: item.data.fatherOccupation,
            motherName: item.data.motherName,
            motherOccupation: item.data.motherOccupation,
            guardianName: item.data.guardianName,
            guardianRelation: item.data.guardianRelation,
            parentPhone: item.data.parentPhone,
            phone: item.data.phone,
            parentWhatsapp: item.data.parentWhatsapp,
            emergencyContact: item.data.emergencyContact,
            city: item.data.city,
            state: item.data.state,
            pincode: item.data.pincode,
            previousSchool: item.data.previousSchool,
            previousClass: item.data.previousClass,
            medicalNotes: item.data.medicalNotes,
            allergies: item.data.allergies,
            transportRequired: item.data.transportRequired,
            transportRoute: item.data.transportRoute,
            hostelRequired: item.data.hostelRequired,
            ...(item.data.parentEmail && { parentEmail: item.data.parentEmail }),
            ...(item.data.address && { address: item.data.address })
          }
        })));
      }

      // 5. Auto-provision Student/Parent login accounts for any unlinked students
      const touchedStudents = [];
      for (let i = 0; i < candidateIds.length; i += 1000) {
        const chunkIds = candidateIds.slice(i, i + 1000);
        const rowsFromDb = await tx.student.findMany({
          where: { studentId: { in: chunkIds } },
          select: {
            id: true,
            userId: true,
            studentId: true,
            name: true,
            email: true,
            rollNumber: true,
            standard: true,
            section: true
          }
        });
        touchedStudents.push(...rowsFromDb);
      }
      const creds = await provisionStudentUserAccounts(touchedStudents, {
        db: tx,
        deferSecurityState: true,
        pendingResetUserIds
      });

      // 6. Consolidated Auto-create missing classes and synchronize live student strength
      const clsSummary = [];
      if (touchedClasses.size > 0) {
        const touchedList = Array.from(touchedClasses.values());
        const standards = [...new Set(touchedList.map(t => t.standard))];
        const sections = [...new Set(touchedList.map(t => t.section))];

        const existingClasses = await tx.class.findMany({
          where: { standard: { in: standards }, section: { in: sections } }
        });
        const classMap = new Map(existingClasses.map(c => [`${c.standard}__${c.section}`, c]));

        const liveCounts = await tx.student.groupBy({
          by: ['standard', 'section'],
          where: { standard: { in: standards }, section: { in: sections } },
          _count: { id: true }
        });
        const countMap = new Map(liveCounts.map(lc => [`${lc.standard}__${lc.section}`, lc._count.id]));

        const classesToCreate = [];
        const classesToUpdate = [];

        for (const clsInfo of touchedList) {
          const key = `${clsInfo.standard}__${clsInfo.section}`;
          const liveEnrolledCount = countMap.get(key) || 0;
          const existingClass = classMap.get(key);

          if (existingClass) {
            classesToUpdate.push({ id: existingClass.id, strength: liveEnrolledCount });
            clsSummary.push({
              standard: clsInfo.standard,
              section: clsInfo.section,
              enrolledCount: liveEnrolledCount,
              status: 'Updated'
            });
          } else {
            classesToCreate.push({
              standard: clsInfo.standard,
              section: clsInfo.section,
              board: 'CBSE',
              strength: liveEnrolledCount
            });
            clsSummary.push({
              standard: clsInfo.standard,
              section: clsInfo.section,
              enrolledCount: liveEnrolledCount,
              status: 'Created New Class'
            });
          }
        }

        if (classesToCreate.length > 0) {
          await tx.class.createMany({
            data: classesToCreate,
            skipDuplicates: true
          });
        }

        if (classesToUpdate.length > 0) {
          await Promise.all(classesToUpdate.map(cu => tx.class.update({
            where: { id: cu.id },
            data: { strength: cu.strength }
          })));
        }
      }

      return { generatedCredentials: creds, classSummary: clsSummary };
    }, { maxWait: 10000, timeout: 60000 });

    for (const uId of pendingResetUserIds) {
      markPasswordResetRequired(uId);
    }

    // Flush cache
    try {
      cache.flush('master:');
      cache.flush('timetable:');
      cache.flush('student:');
    } catch (_) {}

    const durationMs = Date.now() - startTime;

    return res.json({
      status: true,
      success: true,
      message: `Bulk upload completed successfully in ${(durationMs / 1000).toFixed(2)}s. Added ${toCreate.length} new student(s), updated ${toUpdate.length} existing record(s), and created ${generatedCredentials.length} parent/student login account(s).`,
      summary: {
        totalProcessed: rows.length,
        created: toCreate.length,
        updated: toUpdate.length,
        failed: errors.length,
        accountsCreated: generatedCredentials.length,
        defaultPassword: 'Unique temporary password generated per student (change required on first login)',
        generatedCredentials,
        durationMs,
        errors: errors.slice(0, 50),
        classesAffected: classSummary
      }
    });
  } catch (err) {
    console.error('Bulk upload error:', err);
    res.status(500).json({ status: false, message: 'Bulk upload failed: ' + err.message });
  }
});

// GET /api/students/next-admission-number - Auto-suggest next unique admission number
router.get('/next-admission-number', protect, authorize('admin', 'principal', 'teacher', 'perm:admin_panel'), async (req, res) => {
  try {
    const year = new Date().getFullYear();
    let count = 0;
    try {
      count = await prisma.student.count();
    } catch (_) {}
    
    const nextNum = String(count + 1).padStart(3, '0');
    const nextAdmissionNumber = `ADM-${year}-${nextNum}`;

    res.json({
      status: true,
      success: true,
      nextAdmissionNumber,
      admissionNumber: nextAdmissionNumber
    });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

// GET /api/students - List students with optional class, section, search & pagination
router.get('/', protect, authorize('admin', 'principal', 'teacher', 'accountant', 'perm:admin_panel'), async (req, res) => {
  try {
    const {
      standard,
      class: classParam,
      section,
      search,
      satsNumber,
      rollNumber,
      gender,
      category,
      leftSchoolStatus,
      page = 1,
      limit = 20
    } = req.query;
    const stdFilter = standard || classParam || '';
    
    const where = {};
    if (stdFilter && String(stdFilter).toUpperCase() !== 'ALL') where.standard = String(stdFilter);
    if (section && String(section).toUpperCase() !== 'ALL') where.section = String(section).toUpperCase();
    if (gender && gender !== 'ALL') where.gender = String(gender);
    if (category && category !== 'ALL') where.category = String(category);
    if (leftSchoolStatus !== undefined && leftSchoolStatus !== 'ALL') {
      where.leftSchoolStatus = leftSchoolStatus === 'true' || leftSchoolStatus === true;
    }
    if (satsNumber && String(satsNumber).trim()) {
      where.satsNumber = { contains: String(satsNumber).trim(), mode: 'insensitive' };
    }
    if (rollNumber && String(rollNumber).trim()) {
      where.rollNumber = String(rollNumber).trim();
    }

    if (search && String(search).trim()) {
      const queryStr = String(search).trim();
      where.OR = [
        { name: { contains: queryStr, mode: 'insensitive' } },
        { studentId: { contains: queryStr, mode: 'insensitive' } },
        { satsNumber: { contains: queryStr, mode: 'insensitive' } },
        { rollNumber: { contains: queryStr, mode: 'insensitive' } },
        { parentName: { contains: queryStr, mode: 'insensitive' } },
        { parentPhone: { contains: queryStr, mode: 'insensitive' } }
      ];
    }

    const pageNum = parseInt(page) || 1;
    const limitNum = parseInt(limit) || 20;
    const skip = (pageNum - 1) * limitNum;

    let total = 0;
    let students = [];

    try {
      const [countRes, rowsRes] = await Promise.all([
        prisma.student.count({ where }),
        prisma.student.findMany({
          where,
          orderBy: [{ standard: 'asc' }, { section: 'asc' }, { rollNumber: 'asc' }, { name: 'asc' }],
          skip,
          take: limitNum
        })
      ]);
      total = countRes;
      students = rowsRes;
    } catch (dbErr) {
      console.warn('Prisma student query warning, using fallback list:', dbErr.message);
    }

    const formattedList = students.map(formatStudentItem);

    res.json({
      status: true,
      success: true,
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum) || 1,
      data: formattedList,
      students: formattedList
    });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

// GET /api/students/me - Current logged in student profile
router.get('/me', protect, async (req, res) => {
  try {
    let student = null;
    try {
      student = await prisma.student.findFirst({
        where: {
          OR: [
            { userId: req.user.id },
            ...(req.user.email ? [{ email: { equals: req.user.email, mode: 'insensitive' } }, { parentEmail: { equals: req.user.email, mode: 'insensitive' } }] : [])
          ]
        }
      });
    } catch (_) {}

    if (student) {
      return res.json({ status: true, data: formatStudentItem(student) });
    }

    return res.status(404).json({
      status: false,
      message: 'No linked student record found for this account'
    });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

// PUT /api/students/me - Allow logged-in student/parent to fill or update their own profile & contact details
router.put('/me', protect, async (req, res) => {
  try {
    const student = await prisma.student.findFirst({
      where: {
        OR: [
          { userId: req.user.id },
          ...(req.user.email ? [{ email: { equals: req.user.email, mode: 'insensitive' } }, { parentEmail: { equals: req.user.email, mode: 'insensitive' } }] : [])
        ]
      }
    });

    if (!student) {
      return res.status(404).json({ status: false, message: 'No linked student record found for this account' });
    }

    const p = req.body || {};
    const updateData = {};

    const cleanPhone = (val) => {
      if (val === undefined) return undefined;
      const digits = String(val || '').replace(/\D/g, '');
      return digits.length >= 10 ? digits.slice(-10) : String(val || '').trim();
    };

    if (p.name !== undefined && String(p.name).trim()) updateData.name = String(p.name).trim();
    if (p.dob !== undefined) updateData.dob = parseIndianOrIsoDate(p.dob) || String(p.dob || '').trim();
    if (p.gender !== undefined) updateData.gender = String(p.gender || '').trim();
    if (p.bloodGroup !== undefined) updateData.bloodGroup = String(p.bloodGroup || '').trim();
    if (p.category !== undefined) updateData.category = String(p.category || '').trim();
    if (p.religion !== undefined) updateData.religion = String(p.religion || '').trim();
    if (p.motherTongue !== undefined) updateData.motherTongue = String(p.motherTongue || '').trim();
    if (p.nationality !== undefined) updateData.nationality = String(p.nationality || '').trim();

    if (p.fatherName !== undefined) updateData.fatherName = String(p.fatherName || '').trim();
    if (p.fatherOccupation !== undefined) updateData.fatherOccupation = String(p.fatherOccupation || '').trim();
    if (p.motherName !== undefined) updateData.motherName = String(p.motherName || '').trim();
    if (p.motherOccupation !== undefined) updateData.motherOccupation = String(p.motherOccupation || '').trim();
    if (p.guardianName !== undefined) updateData.guardianName = String(p.guardianName || '').trim();
    if (p.guardianRelation !== undefined) updateData.guardianRelation = String(p.guardianRelation || '').trim();

    if (p.parentName !== undefined) {
      updateData.parentName = String(p.parentName || '').trim();
    } else if (p.fatherName !== undefined || p.motherName !== undefined || p.guardianName !== undefined) {
      const fName = updateData.fatherName !== undefined ? updateData.fatherName : student.fatherName;
      const mName = updateData.motherName !== undefined ? updateData.motherName : student.motherName;
      const gName = updateData.guardianName !== undefined ? updateData.guardianName : student.guardianName;
      const combined = [fName, mName, gName].filter(Boolean).join(' / ');
      if (combined) updateData.parentName = combined;
    }

    if (p.parentPhone !== undefined || p.phone !== undefined) {
      const ph = cleanPhone(p.parentPhone !== undefined ? p.parentPhone : p.phone);
      updateData.parentPhone = ph;
      updateData.phone = ph;
    }
    if (p.parentWhatsapp !== undefined) updateData.parentWhatsapp = cleanPhone(p.parentWhatsapp);
    if (p.parentEmail !== undefined) updateData.parentEmail = String(p.parentEmail || '').trim() || null;
    if (p.emergencyContact !== undefined) updateData.emergencyContact = cleanPhone(p.emergencyContact);

    if (p.address !== undefined) updateData.address = String(p.address || '').trim() || null;
    if (p.city !== undefined) updateData.city = String(p.city || '').trim();
    if (p.state !== undefined) updateData.state = String(p.state || '').trim();
    if (p.pincode !== undefined) updateData.pincode = String(p.pincode || '').trim();
    if (p.photoUrl !== undefined) updateData.photoUrl = p.photoUrl || null;

    const updated = await prisma.student.update({
      where: { id: student.id },
      data: updateData
    });

    try {
      cache.flush('student:');
      cache.flush('master:');
    } catch (_) {}

    const item = formatStudentItem(updated);
    return res.json({
      status: true,
      success: true,
      message: 'Student & parent details saved and synced with school records.',
      data: item,
      student: item
    });
  } catch (err) {
    return res.status(500).json({ status: false, message: err.message || 'Failed to update profile' });
  }
});

// GET /api/students/:id - Get single student details (staff or owning student/parent only)
router.get('/:id', protect, async (req, res) => {
  try {
    const student = await prisma.student.findFirst({
      where: {
        OR: [
          { id: req.params.id },
          { studentId: req.params.id }
        ]
      },
      include: { pickupAuthorizations: true }
    });

    if (!student) {
      return res.status(404).json({ status: false, message: 'Student not found' });
    }

    if (!hasRole(req.user, 'admin', 'principal', 'teacher', 'accountant', 'perm:admin_panel')) {
      const userEmail = (req.user.email || '').toLowerCase().trim();
      const ownsStudent =
        (student.userId && student.userId === req.user.id) ||
        (userEmail && ((student.email || '').toLowerCase().trim() === userEmail || (student.parentEmail || '').toLowerCase().trim() === userEmail));
      if (!ownsStudent) {
        return res.status(403).json({ status: false, message: 'Access denied for this student record' });
      }
    }

    res.json({ status: true, success: true, student: formatStudentItem(student), data: formatStudentItem(student) });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

// POST /api/students - Register/Add new student profile (Admin / Principal / Teacher protected)
router.post('/', protect, authorize('admin', 'principal', 'teacher', 'perm:admin_panel'), async (req, res) => {
  try {
    const payload = req.body || {};
    const {
      name,
      firstName,
      middleName,
      lastName,
      admissionNumber,
      studentId,
      satsNumber,
      dob,
      gender = 'Male',
      standard,
      class: classVal,
      section,
      rollNumber,
      admissionDate,
      academicYear = '2026-2027',
      studentStatus = 'Active',
      bloodGroup,
      category = 'General',
      religion,
      motherTongue,
      nationality = 'Indian',
      parentName,
      fatherName,
      fatherOccupation,
      motherName,
      motherOccupation,
      guardianName,
      guardianRelation,
      parentPhone,
      parentWhatsapp,
      parentEmail,
      emergencyContact,
      address,
      city,
      state,
      pincode,
      previousSchool,
      previousClass,
      medicalNotes,
      allergies,
      transportRequired,
      transportRoute,
      hostelRequired,
      photoUrl
    } = payload;

    const finalAdmissionNo = (admissionNumber || studentId || '').trim();
    const finalStandard = normalizeStandard(standard || classVal || '');
    const finalSection = (section || '').trim().toUpperCase();
    const finalName = (name || [firstName, middleName, lastName].filter(Boolean).join(' ')).trim();
    const finalParentName = (parentName || [fatherName, motherName, guardianName].filter(Boolean).join(' / ')).trim();

    // Validation
    const errors = {};
    if (!finalName) errors.name = 'Full Name is required';
    if (!finalAdmissionNo) errors.admissionNumber = 'Admission Number is required';
    if (!dob) errors.dob = 'Date of Birth is required';
    if (!finalStandard) errors.standard = 'Class Standard is required';
    if (!finalSection) errors.section = 'Section Name is required';
    if (!finalParentName) errors.parentName = "Father's / Guardian's Name is required";
    if (!parentPhone || !String(parentPhone).trim()) {
      errors.parentPhone = 'Parent Phone Number is required';
    } else if (!/^\d{10}$/.test(String(parentPhone).replace(/\D/g, ''))) {
      errors.parentPhone = 'Parent Phone Number must be exactly 10 digits';
    }
    if (parentEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(parentEmail).trim())) {
      errors.parentEmail = 'Invalid Parent Email Address format';
    }

    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ status: false, message: 'Validation failed', errors });
    }

    // Check unique admissionNumber / studentId
    const existingAdmission = await prisma.student.findFirst({
      where: { studentId: finalAdmissionNo }
    }).catch(() => null);

    if (existingAdmission) {
      return res.status(400).json({
        status: false,
        message: `Admission Number "${finalAdmissionNo}" is already in use by another student`,
        errors: { admissionNumber: 'Admission Number must be unique' }
      });
    }

    // Check unique rollNumber per (class + section) if provided
    if (rollNumber && String(rollNumber).trim()) {
      const cleanRoll = String(rollNumber).trim();
      const existingRoll = await prisma.student.findFirst({
        where: {
          standard: finalStandard,
          section: finalSection,
          rollNumber: cleanRoll
        }
      }).catch(() => null);

      if (existingRoll) {
        return res.status(400).json({
          status: false,
          message: `Roll Number "${cleanRoll}" is already assigned in Class ${finalStandard} - ${finalSection}`,
          errors: { rollNumber: 'Roll Number must be unique within class & section' }
        });
      }
    }

    const cleanDob = parseIndianOrIsoDate(dob) || String(dob);
    const cleanAdmDate = parseIndianOrIsoDate(admissionDate) || new Date().toISOString().split('T')[0];
    const cleanPhone = String(parentPhone).replace(/\D/g, '').slice(-10);
    const cleanWhatsapp = parentWhatsapp ? String(parentWhatsapp).replace(/\D/g, '').slice(-10) : '';

    const pendingResetIds = [];
    const { created, generatedCredentials } = await prisma.$transaction(async (tx) => {
      const stu = await tx.student.create({
        data: {
          studentId: finalAdmissionNo,
          satsNumber: satsNumber ? String(satsNumber).trim() : '',
          name: finalName,
          dob: cleanDob,
          gender: gender || 'Male',
          standard: finalStandard,
          section: finalSection,
          rollNumber: rollNumber ? String(rollNumber).trim() : null,
          admissionDate: cleanAdmDate,
          academicYear: String(academicYear || '2026-2027').trim(),
          studentStatus: String(studentStatus || 'Active').trim(),
          bloodGroup: bloodGroup ? String(bloodGroup).trim() : '',
          category: category ? String(category).trim() : 'General',
          religion: religion ? String(religion).trim() : '',
          motherTongue: motherTongue ? String(motherTongue).trim() : '',
          nationality: nationality ? String(nationality).trim() : 'Indian',
          parentName: finalParentName,
          fatherName: fatherName ? String(fatherName).trim() : '',
          fatherOccupation: fatherOccupation ? String(fatherOccupation).trim() : '',
          motherName: motherName ? String(motherName).trim() : '',
          motherOccupation: motherOccupation ? String(motherOccupation).trim() : '',
          guardianName: guardianName ? String(guardianName).trim() : '',
          guardianRelation: guardianRelation ? String(guardianRelation).trim() : '',
          parentPhone: cleanPhone,
          phone: cleanPhone,
          parentWhatsapp: cleanWhatsapp,
          parentEmail: parentEmail ? String(parentEmail).trim() : null,
          emergencyContact: emergencyContact ? String(emergencyContact).trim() : '',
          address: address ? String(address).trim() : null,
          city: city ? String(city).trim() : '',
          state: state ? String(state).trim() : '',
          pincode: pincode ? String(pincode).trim() : '',
          previousSchool: previousSchool ? String(previousSchool).trim() : '',
          previousClass: previousClass ? String(previousClass).trim() : '',
          medicalNotes: medicalNotes ? String(medicalNotes).trim() : '',
          allergies: allergies ? String(allergies).trim() : '',
          transportRequired: Boolean(transportRequired),
          transportRoute: transportRoute ? String(transportRoute).trim() : '',
          hostelRequired: Boolean(hostelRequired),
          photoUrl: photoUrl || null
        }
      });

      // Atomically provision login account & link userId inside the same DB transaction
      const creds = await provisionStudentUserAccounts([stu], {
        db: tx,
        deferSecurityState: true,
        pendingResetUserIds: pendingResetIds
      });
      if (creds.length > 0) {
        const linked = await tx.student.findUnique({ where: { id: stu.id }, select: { userId: true, email: true } });
        if (linked?.userId) stu.userId = linked.userId;
        stu.email = creds[0].loginEmail;
      }

      // Sync class strength atomically
      const enrolled = await tx.student.count({
        where: { standard: finalStandard, section: finalSection }
      });
      await tx.class.updateMany({
        where: { standard: finalStandard, section: finalSection },
        data: { strength: enrolled }
      });

      return { created: stu, generatedCredentials: creds[0] || null };
    }, { maxWait: 10000, timeout: 30000 });

    for (const uId of pendingResetIds) {
      markPasswordResetRequired(uId);
    }

    try {
      cache.flush('master:');
      cache.flush('student:');
    } catch (_) {}

    const item = formatStudentItem(created);
    res.status(201).json({
      status: true,
      success: true,
      message: generatedCredentials
        ? `Student admitted successfully. Login created: ${generatedCredentials.loginEmail}`
        : 'Student admitted successfully',
      data: item,
      student: item,
      generatedCredentials
    });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

// PUT /api/students/:id - Edit/Update student details (Admin / Principal / Teacher protected)
router.put('/:id', protect, authorize('admin', 'principal', 'teacher', 'perm:admin_panel'), async (req, res) => {
  try {
    const id = req.params.id;
    const payload = req.body || {};

    const existing = await prisma.student.findFirst({
      where: { OR: [{ id }, { studentId: id }] }
    });

    if (!existing) {
      return res.status(404).json({ status: false, message: 'Student record not found' });
    }

    const {
      name,
      firstName,
      middleName,
      lastName,
      admissionNumber,
      studentId,
      satsNumber,
      dob,
      gender,
      standard,
      class: classVal,
      section,
      rollNumber,
      admissionDate,
      academicYear,
      studentStatus,
      bloodGroup,
      category,
      religion,
      motherTongue,
      nationality,
      parentName,
      fatherName,
      fatherOccupation,
      motherName,
      motherOccupation,
      guardianName,
      guardianRelation,
      parentPhone,
      parentWhatsapp,
      parentEmail,
      emergencyContact,
      address,
      city,
      state,
      pincode,
      previousSchool,
      previousClass,
      medicalNotes,
      allergies,
      transportRequired,
      transportRoute,
      hostelRequired,
      photoUrl,
      leftSchoolStatus
    } = payload;

    const finalAdmissionNo = (admissionNumber || studentId || existing.studentId).trim();
    const finalStandard = normalizeStandard(standard || classVal || existing.standard);
    const finalSection = (section || existing.section).trim().toUpperCase();
    const finalName = (name || ((firstName || lastName) ? [firstName, middleName, lastName].filter(Boolean).join(' ') : '') || '').trim();
    const finalParentName = (parentName || (fatherName || motherName || guardianName ? [fatherName, motherName, guardianName].filter(Boolean).join(' / ') : '') || '').trim();

    // Validate phone if passed
    if (parentPhone && !/^\d{10}$/.test(String(parentPhone).replace(/\D/g, ''))) {
      return res.status(400).json({
        status: false,
        message: 'Parent Phone Number must be exactly 10 digits',
        errors: { parentPhone: 'Parent Phone Number must be exactly 10 digits' }
      });
    }

    // Check unique admissionNumber if modified
    if (finalAdmissionNo !== existing.studentId) {
      const conflictAdmission = await prisma.student.findFirst({
        where: { studentId: finalAdmissionNo, id: { not: existing.id } }
      });
      if (conflictAdmission) {
        return res.status(400).json({
          status: false,
          message: `Admission Number "${finalAdmissionNo}" is already in use by another student`,
          errors: { admissionNumber: 'Admission Number must be unique' }
        });
      }
    }

    // Check unique rollNumber if modified
    if (rollNumber !== undefined && String(rollNumber).trim() && (String(rollNumber).trim() !== existing.rollNumber || finalStandard !== existing.standard || finalSection !== existing.section)) {
      const cleanRoll = String(rollNumber).trim();
      const conflictRoll = await prisma.student.findFirst({
        where: {
          standard: finalStandard,
          section: finalSection,
          rollNumber: cleanRoll,
          id: { not: existing.id }
        }
      });
      if (conflictRoll) {
        return res.status(400).json({
          status: false,
          message: `Roll Number "${cleanRoll}" is already assigned in Class ${finalStandard} - ${finalSection}`,
          errors: { rollNumber: 'Roll Number must be unique within class & section' }
        });
      }
    }

    const cleanDob = dob ? (parseIndianOrIsoDate(dob) || String(dob)) : undefined;
    const cleanAdmDate = admissionDate ? (parseIndianOrIsoDate(admissionDate) || String(admissionDate)) : undefined;
    const cleanPhone = parentPhone ? String(parentPhone).replace(/\D/g, '').slice(-10) : undefined;
    const cleanWhatsapp = parentWhatsapp !== undefined ? (parentWhatsapp ? String(parentWhatsapp).replace(/\D/g, '').slice(-10) : '') : undefined;

    const updated = await prisma.student.update({
      where: { id: existing.id },
      data: {
        studentId: finalAdmissionNo,
        ...(finalName && { name: finalName }),
        ...(cleanDob && { dob: cleanDob }),
        ...(gender && { gender }),
        ...(finalStandard && { standard: finalStandard }),
        ...(finalSection && { section: finalSection }),
        ...(rollNumber !== undefined && { rollNumber: rollNumber ? String(rollNumber).trim() : null }),
        ...(cleanAdmDate && { admissionDate: cleanAdmDate }),
        ...(satsNumber !== undefined && { satsNumber: String(satsNumber).trim() }),
        ...(bloodGroup !== undefined && { bloodGroup: String(bloodGroup).trim() }),
        ...(category !== undefined && { category: String(category).trim() }),
        ...(religion !== undefined && { religion: String(religion).trim() }),
        ...(motherTongue !== undefined && { motherTongue: String(motherTongue).trim() }),
        ...(nationality !== undefined && { nationality: String(nationality).trim() }),
        ...(academicYear !== undefined && { academicYear: String(academicYear).trim() }),
        ...(studentStatus !== undefined && { studentStatus: String(studentStatus).trim() }),
        ...(finalParentName && { parentName: finalParentName }),
        ...(fatherName !== undefined && { fatherName: String(fatherName).trim() }),
        ...(fatherOccupation !== undefined && { fatherOccupation: String(fatherOccupation).trim() }),
        ...(motherName !== undefined && { motherName: String(motherName).trim() }),
        ...(motherOccupation !== undefined && { motherOccupation: String(motherOccupation).trim() }),
        ...(guardianName !== undefined && { guardianName: String(guardianName).trim() }),
        ...(guardianRelation !== undefined && { guardianRelation: String(guardianRelation).trim() }),
        ...(cleanPhone && { parentPhone: cleanPhone, phone: cleanPhone }),
        ...(cleanWhatsapp !== undefined && { parentWhatsapp: cleanWhatsapp }),
        ...(parentEmail !== undefined && { parentEmail: parentEmail ? String(parentEmail).trim() : null }),
        ...(emergencyContact !== undefined && { emergencyContact: String(emergencyContact).trim() }),
        ...(address !== undefined && { address: address ? String(address).trim() : null }),
        ...(city !== undefined && { city: String(city).trim() }),
        ...(state !== undefined && { state: String(state).trim() }),
        ...(pincode !== undefined && { pincode: String(pincode).trim() }),
        ...(previousSchool !== undefined && { previousSchool: String(previousSchool).trim() }),
        ...(previousClass !== undefined && { previousClass: String(previousClass).trim() }),
        ...(medicalNotes !== undefined && { medicalNotes: String(medicalNotes).trim() }),
        ...(allergies !== undefined && { allergies: String(allergies).trim() }),
        ...(transportRequired !== undefined && { transportRequired: Boolean(transportRequired) }),
        ...(transportRoute !== undefined && { transportRoute: String(transportRoute).trim() }),
        ...(hostelRequired !== undefined && { hostelRequired: Boolean(hostelRequired) }),
        ...(photoUrl !== undefined && { photoUrl }),
        ...(leftSchoolStatus !== undefined && { leftSchoolStatus: Boolean(leftSchoolStatus) })
      }
    });

    // Sync class strength for both old class and new class if standard or section changed
    try {
      const classesToSync = [{ standard: finalStandard, section: finalSection }];
      if (existing.standard !== finalStandard || existing.section !== finalSection) {
        classesToSync.push({ standard: existing.standard, section: existing.section });
      }
      for (const cls of classesToSync) {
        if (cls.standard && cls.section) {
          const enrolled = await prisma.student.count({
            where: { standard: cls.standard, section: cls.section }
          });
          await prisma.class.updateMany({
            where: { standard: cls.standard, section: cls.section },
            data: { strength: enrolled }
          });
        }
      }
      cache.flush('master:');
      cache.flush('student:');
    } catch (_) {}

    const item = formatStudentItem(updated);
    res.json({
      status: true,
      success: true,
      message: 'Student profile updated successfully',
      data: item,
      student: item
    });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

// Helper to remove Student records, orphaned student-role User logins, and resync Class strength atomically
async function deleteStudentsBatchAtomic(idsToMatch = [], actorName = 'Admin') {
  const cleanIds = Array.from(new Set((idsToMatch || []).map(x => String(x || '').trim()).filter(Boolean)));
  if (cleanIds.length === 0) return { deletedCount: 0, deletedUserCount: 0, touchedClasses: [] };

  const existingStudents = await prisma.student.findMany({
    where: { OR: [{ id: { in: cleanIds } }, { studentId: { in: cleanIds } }] },
    select: { id: true, userId: true, studentId: true, standard: true, section: true }
  });

  if (existingStudents.length === 0) {
    return { deletedCount: 0, deletedUserCount: 0, touchedClasses: [] };
  }

  const dbStudentIds = existingStudents.map(s => s.id);
  const candidateUserIds = Array.from(new Set(existingStudents.map(s => s.userId).filter(Boolean)));
  const touchedClassPairs = new Map();
  for (const s of existingStudents) {
    if (s.standard && s.section) {
      touchedClassPairs.set(`${s.standard}__${s.section}`, { standard: s.standard, section: s.section });
    }
  }

  const result = await prisma.$transaction(async (tx) => {
    const delRes = await tx.student.deleteMany({
      where: { id: { in: dbStudentIds } }
    });

    let deletedUserCount = 0;
    if (candidateUserIds.length > 0) {
      const stillReferenced = await tx.student.findMany({
        where: { userId: { in: candidateUserIds } },
        select: { userId: true }
      });
      const keepUserSet = new Set(stillReferenced.map(r => r.userId));
      const orphanUserIds = candidateUserIds.filter(uid => !keepUserSet.has(uid));
      if (orphanUserIds.length > 0) {
        const uDel = await tx.user.deleteMany({
          where: { id: { in: orphanUserIds }, role: 'student' }
        });
        deletedUserCount = uDel.count;
      }
    }

    for (const pair of touchedClassPairs.values()) {
      const enrolled = await tx.student.count({
        where: { standard: pair.standard, section: pair.section }
      });
      await tx.class.updateMany({
        where: { standard: pair.standard, section: pair.section },
        data: { strength: enrolled }
      });
    }

    await tx.securityAuditLog.create({
      data: {
        userOrRole: actorName,
        action: dbStudentIds.length > 1 ? 'BULK_STUDENT_DELETE' : 'STUDENT_DELETE',
        details: `Deleted ${delRes.count} student record(s) and ${deletedUserCount} orphaned student user account(s).`,
        ipAddress: ''
      }
    }).catch(() => {});

    return { deletedCount: delRes.count, deletedUserCount };
  });

  promotionStore.removeStudentBaselineRecords(dbStudentIds);
  try {
    cache.flush('master:');
    cache.flush('timetable:');
    cache.flush('student:');
  } catch (_) {}

  return {
    deletedCount: result.deletedCount,
    deletedUserCount: result.deletedUserCount,
    touchedClasses: Array.from(touchedClassPairs.values())
  };
}

// POST /api/students/bulk-delete - Remove multiple selected student records atomically (Admin / Principal protected)
router.post('/bulk-delete', protect, authorize('admin', 'principal', 'perm:admin_panel'), async (req, res) => {
  try {
    const { studentIds } = req.body || {};
    if (!Array.isArray(studentIds) || studentIds.length === 0) {
      return res.status(400).json({ status: false, message: 'Select at least one student to delete.' });
    }
    if (studentIds.length > 1000) {
      return res.status(400).json({ status: false, message: 'Cannot delete more than 1,000 students in a single batch.' });
    }

    const summary = await deleteStudentsBatchAtomic(studentIds, req.user?.name || req.user?.email || 'Admin');
    if (summary.deletedCount === 0) {
      return res.status(404).json({ status: false, message: 'No matching student records found.' });
    }

    res.json({
      status: true,
      success: true,
      message: `Successfully deleted ${summary.deletedCount} student record(s).`,
      summary
    });
  } catch (err) {
    res.status(500).json({ status: false, message: 'Bulk delete failed: ' + err.message });
  }
});

// POST /api/students/bulk-reassign - Move selected students to the correct Class & Section atomically (Admin / Principal protected)
router.post('/bulk-reassign', protect, authorize('admin', 'principal', 'perm:admin_panel'), async (req, res) => {
  try {
    const { studentIds, targetStandard, targetSection } = req.body || {};
    if (!Array.isArray(studentIds) || studentIds.length === 0) {
      return res.status(400).json({ status: false, message: 'Select at least one student to move.' });
    }
    if (studentIds.length > 1000) {
      return res.status(400).json({ status: false, message: 'Cannot reassign more than 1,000 students in a single batch.' });
    }
    const cleanStd = normalizeStandard(targetStandard);
    const cleanSec = String(targetSection || 'A').trim().toUpperCase();
    if (!cleanStd) {
      return res.status(400).json({ status: false, message: 'Valid Target Class Standard is required.' });
    }

    const cleanIds = Array.from(new Set(studentIds.map(x => String(x || '').trim()).filter(Boolean)));
    const existingStudents = await prisma.student.findMany({
      where: { OR: [{ id: { in: cleanIds } }, { studentId: { in: cleanIds } }] },
      select: { id: true, standard: true, section: true }
    });
    if (existingStudents.length === 0) {
      return res.status(404).json({ status: false, message: 'No matching student records found.' });
    }

    const dbStudentIds = existingStudents.map(s => s.id);
    const touchedClassPairs = new Map();
    touchedClassPairs.set(`${cleanStd}__${cleanSec}`, { standard: cleanStd, section: cleanSec });
    for (const s of existingStudents) {
      if (s.standard && s.section) {
        touchedClassPairs.set(`${s.standard}__${s.section}`, { standard: s.standard, section: s.section });
      }
    }

    const updatedCount = await prisma.$transaction(async (tx) => {
      const upRes = await tx.student.updateMany({
        where: { id: { in: dbStudentIds } },
        data: { standard: cleanStd, section: cleanSec }
      });

      const existingTargetClass = await tx.class.findUnique({
        where: { standard_section: { standard: cleanStd, section: cleanSec } }
      });
      if (!existingTargetClass) {
        await tx.class.create({
          data: { standard: cleanStd, section: cleanSec, board: 'CBSE', strength: 0 }
        });
      }

      for (const pair of touchedClassPairs.values()) {
        const enrolled = await tx.student.count({
          where: { standard: pair.standard, section: pair.section }
        });
        await tx.class.updateMany({
          where: { standard: pair.standard, section: pair.section },
          data: { strength: enrolled }
        });
      }

      await tx.securityAuditLog.create({
        data: {
          userOrRole: req.user?.name || req.user?.email || 'Admin',
          action: 'BULK_STUDENT_REASSIGN',
          details: `Reassigned ${upRes.count} student(s) to Class ${cleanStd} - ${cleanSec}.`,
          ipAddress: ''
        }
      }).catch(() => {});

      return upRes.count;
    });

    promotionStore.reassignStudentBaselineRecords(dbStudentIds, cleanStd, cleanSec);
    try {
      cache.flush('master:');
      cache.flush('timetable:');
      cache.flush('student:');
    } catch (_) {}

    res.json({
      status: true,
      success: true,
      message: `Moved ${updatedCount} student(s) to Class ${cleanStd} - Section ${cleanSec}.`,
      summary: { updatedCount, targetStandard: cleanStd, targetSection: cleanSec }
    });
  } catch (err) {
    res.status(500).json({ status: false, message: 'Bulk class move failed: ' + err.message });
  }
});

// DELETE /api/students/:id - Remove student (Admin / Principal protected)
router.delete('/:id', protect, authorize('admin', 'principal', 'perm:admin_panel'), async (req, res) => {
  try {
    const summary = await deleteStudentsBatchAtomic([req.params.id], req.user?.name || req.user?.email || 'Admin');
    if (summary.deletedCount === 0) {
      return res.status(404).json({ status: false, message: 'Student record not found' });
    }

    res.json({
      status: true,
      success: true,
      message: 'Student record removed successfully'
    });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

export default router;
