import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const prisma = new PrismaClient();

async function bootstrapFreshSchool() {
  try {
    const schoolName = (process.env.SCHOOL_NAME || 'Qelvora School').trim();
    const board = (process.env.SCHOOL_BOARD || 'CBSE').trim();
    const academicYear = (process.env.ACADEMIC_YEAR || '2026-2027').trim();
    const adminName = (process.env.ADMIN_NAME || 'School Administrator').trim();
    const adminEmail = (process.env.ADMIN_EMAIL || 'admin@school.edu').trim().toLowerCase();
    const adminPassword = process.env.ADMIN_PASSWORD || 'Welcome@123';

    const existingSettings = await prisma.schoolSettings.findFirst();
    if (!existingSettings) {
      await prisma.schoolSettings.create({
        data: {
          schoolName,
          board,
          academicYear,
          standardsList: [
            'Nursery', 'LKG', 'UKG',
            '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th',
            '11th Science', '11th Commerce', '11th Arts',
            '12th Science', '12th Commerce', '12th Arts'
          ],
          timings: { start: '08:30', end: '15:30', gracePeriod: 15 },
          period_duration_mins: 45,
          small_break_start: '10:45',
          small_break_mins: 15,
          lunch_break_start: '12:45',
          lunch_break_mins: 45
        }
      });
      console.log(`✅ Created initial SchoolSettings for "${schoolName}" (${board}, ${academicYear}).`);
    } else {
      console.log(`ℹ️ Existing SchoolSettings preserved ("${existingSettings.schoolName}").`);
    }

    const defaultRoles = [
      { name: 'School Principal', permissions: ['all'] },
      { name: 'Department Head', permissions: ['class', 'attendance', 'reports'] },
      { name: 'Senior Educator', permissions: ['class', 'attendance'] },
      { name: 'Assistant Teacher', permissions: ['attendance'] }
    ];
    for (const r of defaultRoles) {
      const existingRole = await prisma.role.findFirst({ where: { name: r.name } });
      if (!existingRole) {
        await prisma.role.create({
          data: {
            ...r,
            rolename: r.name,
            grantAdminPrivilege: r.permissions.includes('all')
          }
        });
      }
    }
    console.log('✅ Verified default staff roles.');

    const existingAdmin = await prisma.user.findUnique({ where: { email: adminEmail } });
    if (!existingAdmin) {
      const passwordHash = await bcrypt.hash(adminPassword, 12);
      await prisma.user.create({
        data: {
          name: adminName,
          email: adminEmail,
          password_hash: passwordHash,
          role: 'admin',
          skip_face: true,
          skip_location: true
        }
      });
      console.log(`✅ Created Admin account: ${adminEmail} / ${adminPassword}`);
    } else {
      console.log(`ℹ️ Admin account already exists: ${adminEmail}`);
    }

    console.log('\n🎉 Fresh school setup complete!');
    console.log('   Next steps after logging in as Admin:');
    console.log('   1. Go to Admin Panel -> School Settings to set School Name, Logo, Board & Timings.');
    console.log('   2. Go to Academic Management -> Bulk Upload Students (Excel/CSV) to create classes & parent logins automatically.');
  } catch (err) {
    console.error('❌ Fresh school bootstrap failed:', err);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

bootstrapFreshSchool();
