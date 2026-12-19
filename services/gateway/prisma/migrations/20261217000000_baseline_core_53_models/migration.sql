-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "password_hash" TEXT NOT NULL,
    "plain_password" TEXT,
    "face_embeddings" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "registeredLat" DOUBLE PRECISION,
    "registeredLng" DOUBLE PRECISION,
    "skip_location" BOOLEAN NOT NULL DEFAULT false,
    "skip_face" BOOLEAN NOT NULL DEFAULT false,
    "role" TEXT NOT NULL DEFAULT 'teacher',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Student" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "studentId" TEXT NOT NULL,
    "satsNumber" TEXT DEFAULT '',
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "dob" TEXT,
    "gender" TEXT DEFAULT 'Male',
    "standard" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "rollNumber" TEXT,
    "admissionDate" TEXT,
    "bloodGroup" TEXT DEFAULT '',
    "category" TEXT DEFAULT 'General',
    "religion" TEXT DEFAULT '',
    "motherTongue" TEXT DEFAULT '',
    "parentName" TEXT,
    "fatherName" TEXT DEFAULT '',
    "fatherOccupation" TEXT DEFAULT '',
    "motherName" TEXT DEFAULT '',
    "motherOccupation" TEXT DEFAULT '',
    "parentPhone" TEXT,
    "parentEmail" TEXT,
    "emergencyContact" TEXT DEFAULT '',
    "address" TEXT,
    "city" TEXT DEFAULT '',
    "state" TEXT DEFAULT '',
    "pincode" TEXT DEFAULT '',
    "previousSchool" TEXT DEFAULT '',
    "previousClass" TEXT DEFAULT '',
    "academicYear" TEXT DEFAULT '2026-2027',
    "studentStatus" TEXT DEFAULT 'Active',
    "nationality" TEXT DEFAULT 'Indian',
    "medicalNotes" TEXT DEFAULT '',
    "allergies" TEXT DEFAULT '',
    "parentWhatsapp" TEXT DEFAULT '',
    "guardianName" TEXT DEFAULT '',
    "guardianRelation" TEXT DEFAULT '',
    "transportRequired" BOOLEAN NOT NULL DEFAULT false,
    "transportRoute" TEXT DEFAULT '',
    "hostelRequired" BOOLEAN NOT NULL DEFAULT false,
    "photoUrl" TEXT,
    "leftSchoolStatus" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Student_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Teacher" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "employeeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "department" TEXT,
    "qualification" TEXT,
    "designation" TEXT,
    "assignedClass" TEXT,
    "assignedSection" TEXT,
    "experience" INTEGER DEFAULT 0,
    "primary_subject" TEXT DEFAULT '',
    "secondary_subject" TEXT DEFAULT '',
    "plain_password" TEXT DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Teacher_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NonTeachingStaff" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NonTeachingStaff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Role" (
    "id" TEXT NOT NULL,
    "roleCode" TEXT NOT NULL DEFAULT '',
    "rolename" TEXT NOT NULL DEFAULT '',
    "grantAdminPrivilege" BOOLEAN NOT NULL DEFAULT false,
    "createdBy" TEXT NOT NULL DEFAULT 'Admin',
    "status" TEXT NOT NULL DEFAULT 'Active',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "name" TEXT,
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Class" (
    "id" TEXT NOT NULL,
    "standard" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "board" TEXT NOT NULL DEFAULT 'CBSE',
    "classTeacherId" TEXT,
    "classTeacherName" TEXT,
    "strength" INTEGER NOT NULL DEFAULT 0,
    "roomNumber" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Class_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Subject" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "standard" TEXT,
    "section" TEXT,
    "board" TEXT DEFAULT 'CBSE',
    "classId" TEXT,
    "className" TEXT,
    "type" TEXT DEFAULT 'Core',
    "weeklyHours" INTEGER DEFAULT 4,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Subject_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Material" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "fileType" TEXT NOT NULL DEFAULT 'pdf',
    "uploadedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Material_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentAttendance" (
    "id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "classId" TEXT NOT NULL,
    "studentId" TEXT DEFAULT '',
    "studentName" TEXT NOT NULL,
    "rollNumber" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'Present',
    "academicYear" TEXT NOT NULL DEFAULT '2026-2027',
    "session" TEXT NOT NULL DEFAULT 'FULL_DAY',
    "method" TEXT NOT NULL DEFAULT 'MANUAL',
    "checkInTime" TEXT NOT NULL DEFAULT '',
    "checkOutTime" TEXT NOT NULL DEFAULT '',
    "markedTime" TEXT NOT NULL DEFAULT '',
    "remarks" TEXT DEFAULT '',
    "markedBy" TEXT DEFAULT '',
    "markedByRole" TEXT DEFAULT '',
    "confidence" DOUBLE PRECISION,
    "deviceInfo" TEXT DEFAULT '',
    "notificationStatus" TEXT NOT NULL DEFAULT 'NONE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentAttendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeacherAttendance" (
    "id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "teacherName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Present',
    "markedTime" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TeacherAttendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Timetable" (
    "id" TEXT NOT NULL,
    "classId" TEXT,
    "standard" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "board" TEXT DEFAULT 'CBSE',
    "day" TEXT NOT NULL,
    "period" INTEGER NOT NULL,
    "subjectId" TEXT,
    "subject" TEXT NOT NULL,
    "subjectCode" TEXT,
    "teacherId" TEXT,
    "teacher" TEXT NOT NULL,
    "employeeId" TEXT,
    "room" TEXT,
    "startTime" TEXT,
    "endTime" TEXT,
    "timeSlot" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Timetable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClassroomVideo" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "standard" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClassroomVideo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClassSession" (
    "id" TEXT NOT NULL,
    "standard" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "teacher" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "startTime" TIMESTAMP(3),
    "endTime" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClassSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveRequest" (
    "id" TEXT NOT NULL,
    "applicantName" TEXT NOT NULL,
    "applicantRole" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "startDate" TEXT NOT NULL,
    "endDate" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaveRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "recipientRole" TEXT NOT NULL,
    "recipientId" TEXT DEFAULT '',
    "targetStandard" TEXT DEFAULT '',
    "targetSection" TEXT DEFAULT '',
    "senderName" TEXT DEFAULT 'School Administration',
    "priority" TEXT DEFAULT 'NORMAL',
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Paper" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "provider" TEXT DEFAULT 'gemini',
    "model" TEXT DEFAULT '',
    "title" TEXT NOT NULL,
    "paper" TEXT NOT NULL,
    "answerKey" TEXT NOT NULL DEFAULT '',
    "markingScheme" TEXT NOT NULL DEFAULT '',
    "structuredData" JSONB,
    "request" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Paper_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TopicSummary" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "schoolId" TEXT,
    "standard" TEXT NOT NULL,
    "board" TEXT NOT NULL DEFAULT 'CBSE',
    "subject" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "style" TEXT NOT NULL DEFAULT 'Standard Notes',
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "keyPoints" JSONB NOT NULL DEFAULT '[]',
    "teacherInstructions" TEXT,
    "sourcesUsed" JSONB NOT NULL DEFAULT '[]',
    "provider" TEXT DEFAULT 'gemini',
    "model" TEXT DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TopicSummary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuestionPaperResource" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT,
    "uploadedBy" TEXT,
    "uploaderName" TEXT,
    "title" TEXT NOT NULL,
    "board" TEXT NOT NULL DEFAULT 'CBSE',
    "academicYear" TEXT DEFAULT '2024-2025',
    "standard" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "chapters" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "documentType" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL DEFAULT 0,
    "fileHash" TEXT DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'processed',
    "errorMessage" TEXT,
    "extractedText" TEXT,
    "chunks" JSONB NOT NULL DEFAULT '[]',
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QuestionPaperResource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SchoolSettings" (
    "id" TEXT NOT NULL,
    "schoolName" TEXT NOT NULL DEFAULT 'Golden Valley Academy',
    "schoolLogo" TEXT NOT NULL DEFAULT '',
    "logoSubtext" TEXT NOT NULL DEFAULT 'Empowering Educational Excellence',
    "schoolType" TEXT NOT NULL DEFAULT 'Co-Educational',
    "board" TEXT NOT NULL DEFAULT 'CBSE',
    "boardsList" TEXT[] DEFAULT ARRAY['CBSE', 'STATE', 'ICSE']::TEXT[],
    "standardsList" TEXT[] DEFAULT ARRAY['Nursery', 'LKG', 'UKG', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th']::TEXT[],
    "face_auth_enabled" BOOLEAN NOT NULL DEFAULT true,
    "location_auth_enabled" BOOLEAN NOT NULL DEFAULT true,
    "academicYear" TEXT NOT NULL DEFAULT '2026-2027',
    "timings" JSONB NOT NULL DEFAULT '{"start":"09:00","end":"16:00","gracePeriod":30}',
    "hours_per_subject" INTEGER NOT NULL DEFAULT 1,
    "period_duration_mins" INTEGER NOT NULL DEFAULT 45,
    "game_period_mins" INTEGER NOT NULL DEFAULT 45,
    "lunch_break_mins" INTEGER NOT NULL DEFAULT 45,
    "lunch_break_start" TEXT NOT NULL DEFAULT '12:00',
    "small_break_mins" INTEGER NOT NULL DEFAULT 15,
    "small_break_start" TEXT NOT NULL DEFAULT '10:30',
    "hours_per_day" INTEGER NOT NULL DEFAULT 8,
    "hours_per_week" INTEGER NOT NULL DEFAULT 40,
    "hours_per_month" INTEGER NOT NULL DEFAULT 160,
    "hours_per_year" INTEGER NOT NULL DEFAULT 1920,
    "weekly_off" TEXT NOT NULL DEFAULT 'Sunday',
    "standardsConfig" JSONB NOT NULL DEFAULT '[]',
    "reportCardTemplate" TEXT NOT NULL DEFAULT 'teal-analytics',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SchoolSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubstituteAssignment" (
    "id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "period" INTEGER NOT NULL,
    "standard" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "absentTeacher" TEXT NOT NULL,
    "substituteTeacher" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Assigned',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubstituteAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeacherClassSubjectMapping" (
    "id" TEXT NOT NULL,
    "teacherId" TEXT,
    "teacherName" TEXT NOT NULL,
    "employeeId" TEXT,
    "classId" TEXT,
    "standard" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "board" TEXT DEFAULT 'CBSE',
    "subjectId" TEXT,
    "subject" TEXT NOT NULL,
    "subjectCode" TEXT,
    "roomNumber" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeacherClassSubjectMapping_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeacherFeedback" (
    "id" TEXT NOT NULL,
    "teacherName" TEXT NOT NULL,
    "feedback" TEXT NOT NULL,
    "rating" INTEGER NOT NULL DEFAULT 5,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeacherFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PickupAuthorization" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "authorizedPersonName" TEXT NOT NULL,
    "authorizedPersonPhone" TEXT NOT NULL,
    "otpCode" TEXT NOT NULL,
    "photoUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Active',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PickupAuthorization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SecurityAuditLog" (
    "id" TEXT NOT NULL,
    "userOrRole" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "details" TEXT,
    "ipAddress" TEXT,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SecurityAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExamType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "fullMarks" DOUBLE PRECISION NOT NULL DEFAULT 100,
    "minPassMarks" DOUBLE PRECISION NOT NULL DEFAULT 35,
    "type" TEXT NOT NULL DEFAULT 'Term/Semester',
    "weightage" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "sequence" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "academicYear" TEXT NOT NULL DEFAULT '2026-2027',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExamType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExamName" (
    "id" TEXT NOT NULL,
    "examTypeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "academicYear" TEXT NOT NULL DEFAULT '2026-2027',
    "startDate" TEXT,
    "endDate" TEXT,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "isLocked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExamName_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExamSchedule" (
    "id" TEXT NOT NULL,
    "examNameId" TEXT NOT NULL,
    "standard" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "subjectId" TEXT,
    "subjectName" TEXT NOT NULL,
    "examDate" TEXT,
    "startTime" TEXT,
    "endTime" TEXT,
    "roomNumber" TEXT,
    "maxMarks" DOUBLE PRECISION NOT NULL DEFAULT 100,
    "minPassMarks" DOUBLE PRECISION NOT NULL DEFAULT 35,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExamSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExamAllocation" (
    "id" TEXT NOT NULL,
    "examNameId" TEXT NOT NULL,
    "standard" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "subjectId" TEXT,
    "subjectName" TEXT NOT NULL,
    "teacherId" TEXT,
    "teacherName" TEXT,
    "employeeId" TEXT,
    "sequence" INTEGER NOT NULL DEFAULT 1,
    "isLocked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExamAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExamMarks" (
    "id" TEXT NOT NULL,
    "examNameId" TEXT NOT NULL,
    "examTypeId" TEXT,
    "studentId" TEXT NOT NULL,
    "rollNumber" TEXT,
    "studentName" TEXT NOT NULL,
    "standard" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "subjectId" TEXT,
    "subjectName" TEXT NOT NULL,
    "maxMarks" DOUBLE PRECISION NOT NULL DEFAULT 100,
    "minMarks" DOUBLE PRECISION NOT NULL DEFAULT 35,
    "marksObtained" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "isAbsent" BOOLEAN NOT NULL DEFAULT false,
    "isPassed" BOOLEAN NOT NULL DEFAULT true,
    "grade" TEXT,
    "gradePoint" DOUBLE PRECISION,
    "remarks" TEXT,
    "isLocked" BOOLEAN NOT NULL DEFAULT false,
    "enteredBy" TEXT,
    "enteredOn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifiedBy" TEXT,
    "modifiedOn" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExamMarks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GradeScale" (
    "id" TEXT NOT NULL,
    "grade" TEXT NOT NULL,
    "minPercent" DOUBLE PRECISION NOT NULL,
    "maxPercent" DOUBLE PRECISION NOT NULL,
    "gradePoint" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "remark" TEXT,
    "sequence" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GradeScale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExamWeightage" (
    "id" TEXT NOT NULL,
    "academicYear" TEXT NOT NULL DEFAULT '2026-2027',
    "examTypeName" TEXT NOT NULL,
    "weightPercent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExamWeightage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CCESkill" (
    "id" TEXT NOT NULL,
    "skillName" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'Co-Scholastic',
    "description" TEXT,
    "sequence" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CCESkill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CCETestType" (
    "id" TEXT NOT NULL,
    "testTypeName" TEXT NOT NULL,
    "description" TEXT,
    "sequence" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CCETestType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentCCEGrade" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "studentName" TEXT NOT NULL,
    "standard" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "academicYear" TEXT NOT NULL DEFAULT '2026-2027',
    "term" TEXT NOT NULL DEFAULT 'Term 1',
    "skillId" TEXT NOT NULL,
    "skillName" TEXT NOT NULL,
    "grade" TEXT NOT NULL,
    "remarks" TEXT,
    "assessedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentCCEGrade_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExamAuditLog" (
    "id" TEXT NOT NULL,
    "examMarksId" TEXT,
    "studentId" TEXT,
    "studentName" TEXT,
    "subjectName" TEXT,
    "examName" TEXT,
    "oldMarks" DOUBLE PRECISION,
    "newMarks" DOUBLE PRECISION,
    "oldIsAbsent" BOOLEAN,
    "newIsAbsent" BOOLEAN,
    "changedBy" TEXT NOT NULL,
    "role" TEXT,
    "reason" TEXT NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExamAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnlineQuestion" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL DEFAULT 'default-inst',
    "subject" TEXT NOT NULL,
    "chapter" TEXT,
    "topic" TEXT,
    "difficulty" TEXT NOT NULL DEFAULT 'MEDIUM',
    "type" TEXT NOT NULL DEFAULT 'SINGLE_CHOICE',
    "questionText" TEXT NOT NULL,
    "questionImage" TEXT,
    "marks" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "negativeMarks" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "explanation" TEXT,
    "explanationImage" TEXT,
    "language" TEXT NOT NULL DEFAULT 'en',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnlineQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnlineQuestionOption" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "optionKey" TEXT NOT NULL,
    "optionText" TEXT NOT NULL,
    "optionImage" TEXT,
    "isCorrect" BOOLEAN NOT NULL DEFAULT false,
    "orderIndex" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "OnlineQuestionOption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnlineExam" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL DEFAULT 'default-inst',
    "examCode" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "instructions" TEXT,
    "academicYear" TEXT NOT NULL DEFAULT '2026-2027',
    "standard" TEXT NOT NULL,
    "section" TEXT,
    "subject" TEXT NOT NULL,
    "durationMinutes" INTEGER NOT NULL DEFAULT 60,
    "totalMarks" DOUBLE PRECISION NOT NULL DEFAULT 100.0,
    "passingMarks" DOUBLE PRECISION NOT NULL DEFAULT 35.0,
    "negativeMarking" BOOLEAN NOT NULL DEFAULT false,
    "negativeMarkValue" DOUBLE PRECISION NOT NULL DEFAULT 0.25,
    "allowPartialCredit" BOOLEAN NOT NULL DEFAULT false,
    "maxAttempts" INTEGER NOT NULL DEFAULT 1,
    "shuffleQuestions" BOOLEAN NOT NULL DEFAULT true,
    "shuffleOptions" BOOLEAN NOT NULL DEFAULT true,
    "enableQuestionRandomization" BOOLEAN NOT NULL DEFAULT false,
    "randomPoolConfig" JSONB,
    "navigationMode" TEXT NOT NULL DEFAULT 'FREE',
    "layoutMode" TEXT NOT NULL DEFAULT 'PAGINATED',
    "resultReleaseMode" TEXT NOT NULL DEFAULT 'IMMEDIATE',
    "resultReleaseTime" TIMESTAMP(3),
    "answerKeyReleaseMode" TEXT NOT NULL DEFAULT 'WITH_RESULTS',
    "enableIntegrityShield" BOOLEAN NOT NULL DEFAULT true,
    "maxIntegrityViolations" INTEGER NOT NULL DEFAULT 5,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "isVersionLocked" BOOLEAN NOT NULL DEFAULT false,
    "questionPaperUrl" TEXT,
    "questionPaperName" TEXT,
    "questionPaperSize" INTEGER,
    "startDateTime" TIMESTAMP(3) NOT NULL,
    "endDateTime" TIMESTAMP(3) NOT NULL,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnlineExam_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnlineExamQuestion" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "orderIndex" INTEGER NOT NULL DEFAULT 0,
    "marks" DOUBLE PRECISION,
    "negativeMarks" DOUBLE PRECISION,
    "questionSnapshot" JSONB NOT NULL,

    CONSTRAINT "OnlineExamQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnlineExamAssignment" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "standard" TEXT,
    "section" TEXT,
    "studentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OnlineExamAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnlineExamAttempt" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "studentName" TEXT NOT NULL,
    "standard" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "rollNumber" TEXT,
    "attemptNumber" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "startTime" TIMESTAMP(3),
    "deadlineTime" TIMESTAMP(3),
    "submitTime" TIMESTAMP(3),
    "timeSpentSeconds" INTEGER NOT NULL DEFAULT 0,
    "shuffledQuestionOrder" JSONB,
    "shuffledOptionOrders" JSONB,
    "totalQuestions" INTEGER NOT NULL DEFAULT 0,
    "answeredCount" INTEGER NOT NULL DEFAULT 0,
    "markedReviewCount" INTEGER NOT NULL DEFAULT 0,
    "correctCount" INTEGER NOT NULL DEFAULT 0,
    "incorrectCount" INTEGER NOT NULL DEFAULT 0,
    "unansweredCount" INTEGER NOT NULL DEFAULT 0,
    "scoreObtained" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "totalPossibleScore" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "percentage" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "isPassed" BOOLEAN NOT NULL DEFAULT false,
    "integrityViolationsCount" INTEGER NOT NULL DEFAULT 0,
    "invalidationReason" TEXT,
    "reEvaluationHistory" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnlineExamAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnlineAttemptAnswer" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "selectedOptionKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isMarkedForReview" BOOLEAN NOT NULL DEFAULT false,
    "isAnswered" BOOLEAN NOT NULL DEFAULT false,
    "isCorrect" BOOLEAN,
    "marksAwarded" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "evaluatedAt" TIMESTAMP(3),
    "lastSavedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OnlineAttemptAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnlineExamIntegrityLog" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "details" TEXT,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OnlineExamIntegrityLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnlineExamAuditLog" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL DEFAULT 'default-inst',
    "examId" TEXT,
    "action" TEXT NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT,
    "actorRole" TEXT,
    "details" JSONB,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OnlineExamAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentBiometric" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "consentStatus" TEXT NOT NULL DEFAULT 'CONSENT_PENDING',
    "guardianName" TEXT DEFAULT '',
    "guardianPhone" TEXT DEFAULT '',
    "guardianRelation" TEXT DEFAULT 'Parent',
    "consentDate" TEXT DEFAULT '',
    "faceTemplate" TEXT,
    "photoThumbnail" TEXT,
    "enrolledBy" TEXT DEFAULT '',
    "enrolledAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentBiometric_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceNotificationLog" (
    "id" TEXT NOT NULL,
    "attendanceId" TEXT DEFAULT '',
    "studentId" TEXT NOT NULL,
    "studentName" TEXT NOT NULL,
    "parentPhone" TEXT DEFAULT '',
    "parentEmail" TEXT DEFAULT '',
    "channel" TEXT NOT NULL,
    "triggerStatus" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "providerResponse" TEXT DEFAULT '',
    "errorMessage" TEXT DEFAULT '',
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retries" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AttendanceNotificationLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceRuleSettings" (
    "id" TEXT NOT NULL,
    "academicYear" TEXT NOT NULL DEFAULT '2026-2027',
    "lateThresholdTime" TEXT NOT NULL DEFAULT '08:45 AM',
    "halfDayThresholdTime" TEXT NOT NULL DEFAULT '11:30 AM',
    "checkOutEnabled" BOOLEAN NOT NULL DEFAULT true,
    "lowAttendanceThreshold" DOUBLE PRECISION NOT NULL DEFAULT 75.0,
    "faceConfidenceThreshold" DOUBLE PRECISION NOT NULL DEFAULT 80.0,
    "allowManualOverride" BOOLEAN NOT NULL DEFAULT true,
    "smsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "emailEnabled" BOOLEAN NOT NULL DEFAULT true,
    "whatsappEnabled" BOOLEAN NOT NULL DEFAULT true,
    "notifyOnAbsent" BOOLEAN NOT NULL DEFAULT true,
    "notifyOnLate" BOOLEAN NOT NULL DEFAULT true,
    "notifyOnPresent" BOOLEAN NOT NULL DEFAULT false,
    "smsTemplate" TEXT NOT NULL DEFAULT 'Dear Parent, your child {studentName} of Class {class} was marked {status} on {date} at {time}. - {schoolName}',
    "emailTemplate" TEXT NOT NULL DEFAULT 'Dear Parent/Guardian, This is to inform you that your child {studentName} (Roll: {rollNumber}) of Class {class} has been marked {status} on {date} at {time}. Please contact school administration if you have questions. - {schoolName}',
    "whatsappTemplate" TEXT NOT NULL DEFAULT 'Dear Parent, your child *{studentName}* of Class *{class}* is marked *{status}* on {date} at {time}. - {schoolName}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AttendanceRuleSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceAuditLog" (
    "id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "classId" TEXT DEFAULT '',
    "studentName" TEXT DEFAULT '',
    "action" TEXT NOT NULL,
    "performedBy" TEXT NOT NULL,
    "performedByRole" TEXT NOT NULL,
    "details" TEXT NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttendanceAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Homework" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "standard" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "teacherId" TEXT,
    "teacherName" TEXT NOT NULL,
    "dueDate" TEXT NOT NULL,
    "attachments" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Homework_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HomeworkSubmission" (
    "id" TEXT NOT NULL,
    "homeworkId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "studentName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "submissionText" TEXT DEFAULT '',
    "attachments" JSONB,
    "grade" TEXT DEFAULT '',
    "feedback" TEXT DEFAULT '',
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "HomeworkSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeacherDailyWork" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT DEFAULT '',
    "teacherId" TEXT DEFAULT '',
    "teacherName" TEXT NOT NULL,
    "employeeId" TEXT DEFAULT '',
    "date" TEXT NOT NULL,
    "standard" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "classId" TEXT DEFAULT '',
    "subject" TEXT NOT NULL,
    "subjectId" TEXT DEFAULT '',
    "period" INTEGER DEFAULT 1,
    "timeSlot" TEXT DEFAULT '',
    "topicTaught" TEXT NOT NULL,
    "workCompleted" TEXT NOT NULL,
    "homeworkAssigned" TEXT DEFAULT '',
    "remarks" TEXT DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'Submitted',
    "academicYear" TEXT DEFAULT '2026-2027',
    "submissionTime" TEXT DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TeacherDailyWork_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ParentNotice" (
    "id" TEXT NOT NULL,
    "targetType" TEXT NOT NULL DEFAULT 'CLASS',
    "targetStandard" TEXT NOT NULL DEFAULT '',
    "targetSection" TEXT NOT NULL DEFAULT '',
    "targetStudentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "category" TEXT NOT NULL DEFAULT 'ANNOUNCEMENT',
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "meetingDate" TEXT DEFAULT '',
    "meetingTime" TEXT DEFAULT '',
    "venue" TEXT DEFAULT '',
    "requiresAck" BOOLEAN NOT NULL DEFAULT false,
    "academicYear" TEXT NOT NULL DEFAULT '2026-2027',
    "senderId" TEXT,
    "senderName" TEXT NOT NULL DEFAULT 'Principal',
    "senderRole" TEXT NOT NULL DEFAULT 'Principal',
    "totalRecipients" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ParentNotice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ParentNoticeRead" (
    "id" TEXT NOT NULL,
    "noticeId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "readByUserId" TEXT,
    "readByName" TEXT DEFAULT '',
    "acknowledged" BOOLEAN NOT NULL DEFAULT false,
    "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledgedAt" TIMESTAMP(3),

    CONSTRAINT "ParentNoticeRead_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");

-- CreateIndex
CREATE INDEX "User_email_idx" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_role_isActive_idx" ON "User"("role", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "Student_studentId_key" ON "Student"("studentId");

-- CreateIndex
CREATE INDEX "Student_standard_section_idx" ON "Student"("standard", "section");

-- CreateIndex
CREATE INDEX "Student_name_idx" ON "Student"("name");

-- CreateIndex
CREATE INDEX "Student_satsNumber_idx" ON "Student"("satsNumber");

-- CreateIndex
CREATE INDEX "Student_parentEmail_idx" ON "Student"("parentEmail");

-- CreateIndex
CREATE INDEX "Student_parentPhone_idx" ON "Student"("parentPhone");

-- CreateIndex
CREATE INDEX "Student_rollNumber_idx" ON "Student"("rollNumber");

-- CreateIndex
CREATE INDEX "Student_studentStatus_idx" ON "Student"("studentStatus");

-- CreateIndex
CREATE INDEX "Student_academicYear_idx" ON "Student"("academicYear");

-- CreateIndex
CREATE INDEX "Student_standard_section_rollNumber_idx" ON "Student"("standard", "section", "rollNumber");

-- CreateIndex
CREATE INDEX "Student_leftSchoolStatus_standard_section_rollNumber_idx" ON "Student"("leftSchoolStatus", "standard", "section", "rollNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Teacher_employeeId_key" ON "Teacher"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "Teacher_email_key" ON "Teacher"("email");

-- CreateIndex
CREATE INDEX "Teacher_name_idx" ON "Teacher"("name");

-- CreateIndex
CREATE INDEX "Teacher_department_idx" ON "Teacher"("department");

-- CreateIndex
CREATE INDEX "Teacher_userId_idx" ON "Teacher"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "NonTeachingStaff_employeeId_key" ON "NonTeachingStaff"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "Class_standard_section_key" ON "Class"("standard", "section");

-- CreateIndex
CREATE INDEX "Subject_standard_section_idx" ON "Subject"("standard", "section");

-- CreateIndex
CREATE INDEX "Material_subjectId_idx" ON "Material"("subjectId");

-- CreateIndex
CREATE INDEX "StudentAttendance_date_classId_idx" ON "StudentAttendance"("date", "classId");

-- CreateIndex
CREATE INDEX "StudentAttendance_classId_date_idx" ON "StudentAttendance"("classId", "date");

-- CreateIndex
CREATE INDEX "StudentAttendance_studentId_date_idx" ON "StudentAttendance"("studentId", "date");

-- CreateIndex
CREATE INDEX "StudentAttendance_date_status_idx" ON "StudentAttendance"("date", "status");

-- CreateIndex
CREATE UNIQUE INDEX "StudentAttendance_date_classId_studentName_session_key" ON "StudentAttendance"("date", "classId", "studentName", "session");

-- CreateIndex
CREATE INDEX "TeacherAttendance_date_idx" ON "TeacherAttendance"("date");

-- CreateIndex
CREATE INDEX "TeacherAttendance_teacherName_idx" ON "TeacherAttendance"("teacherName");

-- CreateIndex
CREATE INDEX "TeacherAttendance_teacherName_date_idx" ON "TeacherAttendance"("teacherName", "date");

-- CreateIndex
CREATE UNIQUE INDEX "TeacherAttendance_date_teacherName_key" ON "TeacherAttendance"("date", "teacherName");

-- CreateIndex
CREATE INDEX "Timetable_teacherId_day_idx" ON "Timetable"("teacherId", "day");

-- CreateIndex
CREATE INDEX "Timetable_standard_section_day_idx" ON "Timetable"("standard", "section", "day");

-- CreateIndex
CREATE INDEX "Timetable_classId_day_idx" ON "Timetable"("classId", "day");

-- CreateIndex
CREATE INDEX "Timetable_day_idx" ON "Timetable"("day");

-- CreateIndex
CREATE INDEX "ClassroomVideo_standard_idx" ON "ClassroomVideo"("standard");

-- CreateIndex
CREATE INDEX "ClassSession_standard_section_status_idx" ON "ClassSession"("standard", "section", "status");

-- CreateIndex
CREATE INDEX "LeaveRequest_applicantRole_status_idx" ON "LeaveRequest"("applicantRole", "status");

-- CreateIndex
CREATE INDEX "LeaveRequest_status_idx" ON "LeaveRequest"("status");

-- CreateIndex
CREATE INDEX "LeaveRequest_status_startDate_endDate_idx" ON "LeaveRequest"("status", "startDate", "endDate");

-- CreateIndex
CREATE INDEX "Notification_recipientRole_isRead_idx" ON "Notification"("recipientRole", "isRead");

-- CreateIndex
CREATE INDEX "Notification_recipientId_idx" ON "Notification"("recipientId");

-- CreateIndex
CREATE INDEX "Notification_targetStandard_targetSection_idx" ON "Notification"("targetStandard", "targetSection");

-- CreateIndex
CREATE INDEX "Notification_createdAt_idx" ON "Notification"("createdAt");

-- CreateIndex
CREATE INDEX "Paper_userId_idx" ON "Paper"("userId");

-- CreateIndex
CREATE INDEX "TopicSummary_userId_idx" ON "TopicSummary"("userId");

-- CreateIndex
CREATE INDEX "TopicSummary_standard_subject_topic_idx" ON "TopicSummary"("standard", "subject", "topic");

-- CreateIndex
CREATE INDEX "QuestionPaperResource_board_standard_subject_idx" ON "QuestionPaperResource"("board", "standard", "subject");

-- CreateIndex
CREATE INDEX "QuestionPaperResource_documentType_idx" ON "QuestionPaperResource"("documentType");

-- CreateIndex
CREATE INDEX "QuestionPaperResource_status_idx" ON "QuestionPaperResource"("status");

-- CreateIndex
CREATE INDEX "QuestionPaperResource_fileHash_idx" ON "QuestionPaperResource"("fileHash");

-- CreateIndex
CREATE INDEX "SubstituteAssignment_date_idx" ON "SubstituteAssignment"("date");

-- CreateIndex
CREATE INDEX "SubstituteAssignment_standard_section_date_idx" ON "SubstituteAssignment"("standard", "section", "date");

-- CreateIndex
CREATE INDEX "TeacherClassSubjectMapping_teacherId_idx" ON "TeacherClassSubjectMapping"("teacherId");

-- CreateIndex
CREATE INDEX "TeacherClassSubjectMapping_standard_section_idx" ON "TeacherClassSubjectMapping"("standard", "section");

-- CreateIndex
CREATE INDEX "TeacherFeedback_teacherName_idx" ON "TeacherFeedback"("teacherName");

-- CreateIndex
CREATE INDEX "PickupAuthorization_studentId_status_idx" ON "PickupAuthorization"("studentId", "status");

-- CreateIndex
CREATE INDEX "SecurityAuditLog_userOrRole_timestamp_idx" ON "SecurityAuditLog"("userOrRole", "timestamp");

-- CreateIndex
CREATE INDEX "SecurityAuditLog_timestamp_idx" ON "SecurityAuditLog"("timestamp");

-- CreateIndex
CREATE INDEX "ExamType_academicYear_isActive_idx" ON "ExamType"("academicYear", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "ExamType_name_academicYear_key" ON "ExamType"("name", "academicYear");

-- CreateIndex
CREATE INDEX "ExamName_academicYear_isPublished_idx" ON "ExamName"("academicYear", "isPublished");

-- CreateIndex
CREATE UNIQUE INDEX "ExamName_name_academicYear_key" ON "ExamName"("name", "academicYear");

-- CreateIndex
CREATE INDEX "ExamSchedule_examNameId_standard_section_idx" ON "ExamSchedule"("examNameId", "standard", "section");

-- CreateIndex
CREATE INDEX "ExamAllocation_teacherId_examNameId_idx" ON "ExamAllocation"("teacherId", "examNameId");

-- CreateIndex
CREATE UNIQUE INDEX "ExamAllocation_examNameId_standard_section_subjectName_key" ON "ExamAllocation"("examNameId", "standard", "section", "subjectName");

-- CreateIndex
CREATE INDEX "ExamMarks_standard_section_examNameId_idx" ON "ExamMarks"("standard", "section", "examNameId");

-- CreateIndex
CREATE INDEX "ExamMarks_studentId_examNameId_idx" ON "ExamMarks"("studentId", "examNameId");

-- CreateIndex
CREATE INDEX "ExamMarks_studentId_idx" ON "ExamMarks"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "ExamMarks_studentId_examNameId_subjectName_key" ON "ExamMarks"("studentId", "examNameId", "subjectName");

-- CreateIndex
CREATE UNIQUE INDEX "GradeScale_grade_key" ON "GradeScale"("grade");

-- CreateIndex
CREATE UNIQUE INDEX "ExamWeightage_academicYear_examTypeName_key" ON "ExamWeightage"("academicYear", "examTypeName");

-- CreateIndex
CREATE UNIQUE INDEX "CCESkill_skillName_key" ON "CCESkill"("skillName");

-- CreateIndex
CREATE UNIQUE INDEX "CCETestType_testTypeName_key" ON "CCETestType"("testTypeName");

-- CreateIndex
CREATE INDEX "StudentCCEGrade_standard_section_academicYear_idx" ON "StudentCCEGrade"("standard", "section", "academicYear");

-- CreateIndex
CREATE INDEX "StudentCCEGrade_studentId_academicYear_idx" ON "StudentCCEGrade"("studentId", "academicYear");

-- CreateIndex
CREATE UNIQUE INDEX "StudentCCEGrade_studentId_academicYear_term_skillName_key" ON "StudentCCEGrade"("studentId", "academicYear", "term", "skillName");

-- CreateIndex
CREATE INDEX "ExamAuditLog_studentId_timestamp_idx" ON "ExamAuditLog"("studentId", "timestamp");

-- CreateIndex
CREATE INDEX "ExamAuditLog_timestamp_idx" ON "ExamAuditLog"("timestamp");

-- CreateIndex
CREATE INDEX "OnlineQuestion_subject_difficulty_idx" ON "OnlineQuestion"("subject", "difficulty");

-- CreateIndex
CREATE INDEX "OnlineQuestion_institutionId_status_idx" ON "OnlineQuestion"("institutionId", "status");

-- CreateIndex
CREATE INDEX "OnlineQuestionOption_questionId_idx" ON "OnlineQuestionOption"("questionId");

-- CreateIndex
CREATE UNIQUE INDEX "OnlineExam_examCode_key" ON "OnlineExam"("examCode");

-- CreateIndex
CREATE INDEX "OnlineExam_institutionId_status_idx" ON "OnlineExam"("institutionId", "status");

-- CreateIndex
CREATE INDEX "OnlineExam_academicYear_standard_idx" ON "OnlineExam"("academicYear", "standard");

-- CreateIndex
CREATE INDEX "OnlineExam_startDateTime_endDateTime_idx" ON "OnlineExam"("startDateTime", "endDateTime");

-- CreateIndex
CREATE INDEX "OnlineExamQuestion_examId_orderIndex_idx" ON "OnlineExamQuestion"("examId", "orderIndex");

-- CreateIndex
CREATE UNIQUE INDEX "OnlineExamQuestion_examId_questionId_key" ON "OnlineExamQuestion"("examId", "questionId");

-- CreateIndex
CREATE INDEX "OnlineExamAssignment_examId_idx" ON "OnlineExamAssignment"("examId");

-- CreateIndex
CREATE INDEX "OnlineExamAssignment_standard_section_idx" ON "OnlineExamAssignment"("standard", "section");

-- CreateIndex
CREATE INDEX "OnlineExamAssignment_studentId_idx" ON "OnlineExamAssignment"("studentId");

-- CreateIndex
CREATE INDEX "OnlineExamAttempt_examId_studentId_idx" ON "OnlineExamAttempt"("examId", "studentId");

-- CreateIndex
CREATE INDEX "OnlineExamAttempt_examId_status_scoreObtained_idx" ON "OnlineExamAttempt"("examId", "status", "scoreObtained");

-- CreateIndex
CREATE INDEX "OnlineExamAttempt_studentId_status_idx" ON "OnlineExamAttempt"("studentId", "status");

-- CreateIndex
CREATE INDEX "OnlineExamAttempt_status_idx" ON "OnlineExamAttempt"("status");

-- CreateIndex
CREATE INDEX "OnlineAttemptAnswer_attemptId_idx" ON "OnlineAttemptAnswer"("attemptId");

-- CreateIndex
CREATE UNIQUE INDEX "OnlineAttemptAnswer_attemptId_questionId_key" ON "OnlineAttemptAnswer"("attemptId", "questionId");

-- CreateIndex
CREATE INDEX "OnlineExamIntegrityLog_attemptId_idx" ON "OnlineExamIntegrityLog"("attemptId");

-- CreateIndex
CREATE INDEX "OnlineExamAuditLog_institutionId_action_idx" ON "OnlineExamAuditLog"("institutionId", "action");

-- CreateIndex
CREATE INDEX "OnlineExamAuditLog_examId_idx" ON "OnlineExamAuditLog"("examId");

-- CreateIndex
CREATE UNIQUE INDEX "StudentBiometric_studentId_key" ON "StudentBiometric"("studentId");

-- CreateIndex
CREATE INDEX "StudentBiometric_consentStatus_idx" ON "StudentBiometric"("consentStatus");

-- CreateIndex
CREATE INDEX "StudentBiometric_studentId_idx" ON "StudentBiometric"("studentId");

-- CreateIndex
CREATE INDEX "AttendanceNotificationLog_studentId_sentAt_idx" ON "AttendanceNotificationLog"("studentId", "sentAt");

-- CreateIndex
CREATE INDEX "AttendanceNotificationLog_channel_status_idx" ON "AttendanceNotificationLog"("channel", "status");

-- CreateIndex
CREATE INDEX "AttendanceAuditLog_date_action_idx" ON "AttendanceAuditLog"("date", "action");

-- CreateIndex
CREATE INDEX "Homework_standard_section_idx" ON "Homework"("standard", "section");

-- CreateIndex
CREATE INDEX "Homework_teacherId_idx" ON "Homework"("teacherId");

-- CreateIndex
CREATE INDEX "Homework_subject_idx" ON "Homework"("subject");

-- CreateIndex
CREATE INDEX "HomeworkSubmission_studentId_idx" ON "HomeworkSubmission"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "HomeworkSubmission_homeworkId_studentId_key" ON "HomeworkSubmission"("homeworkId", "studentId");

-- CreateIndex
CREATE INDEX "TeacherDailyWork_date_idx" ON "TeacherDailyWork"("date");

-- CreateIndex
CREATE INDEX "TeacherDailyWork_teacherId_date_idx" ON "TeacherDailyWork"("teacherId", "date");

-- CreateIndex
CREATE INDEX "TeacherDailyWork_employeeId_date_idx" ON "TeacherDailyWork"("employeeId", "date");

-- CreateIndex
CREATE INDEX "TeacherDailyWork_teacherName_date_idx" ON "TeacherDailyWork"("teacherName", "date");

-- CreateIndex
CREATE INDEX "TeacherDailyWork_standard_section_date_idx" ON "TeacherDailyWork"("standard", "section", "date");

-- CreateIndex
CREATE INDEX "TeacherDailyWork_subject_idx" ON "TeacherDailyWork"("subject");

-- CreateIndex
CREATE INDEX "TeacherDailyWork_academicYear_idx" ON "TeacherDailyWork"("academicYear");

-- CreateIndex
CREATE INDEX "TeacherDailyWork_schoolId_date_idx" ON "TeacherDailyWork"("schoolId", "date");

-- CreateIndex
CREATE INDEX "ParentNotice_targetType_targetStandard_targetSection_idx" ON "ParentNotice"("targetType", "targetStandard", "targetSection");

-- CreateIndex
CREATE INDEX "ParentNotice_category_idx" ON "ParentNotice"("category");

-- CreateIndex
CREATE INDEX "ParentNotice_priority_idx" ON "ParentNotice"("priority");

-- CreateIndex
CREATE INDEX "ParentNotice_createdAt_idx" ON "ParentNotice"("createdAt");

-- CreateIndex
CREATE INDEX "ParentNotice_academicYear_idx" ON "ParentNotice"("academicYear");

-- CreateIndex
CREATE INDEX "ParentNoticeRead_studentId_idx" ON "ParentNoticeRead"("studentId");

-- CreateIndex
CREATE INDEX "ParentNoticeRead_noticeId_idx" ON "ParentNoticeRead"("noticeId");

-- CreateIndex
CREATE UNIQUE INDEX "ParentNoticeRead_noticeId_studentId_key" ON "ParentNoticeRead"("noticeId", "studentId");

-- AddForeignKey
ALTER TABLE "Student" ADD CONSTRAINT "Student_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Teacher" ADD CONSTRAINT "Teacher_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Material" ADD CONSTRAINT "Material_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentAttendance" ADD CONSTRAINT "StudentAttendance_classId_fkey" FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PickupAuthorization" ADD CONSTRAINT "PickupAuthorization_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamName" ADD CONSTRAINT "ExamName_examTypeId_fkey" FOREIGN KEY ("examTypeId") REFERENCES "ExamType"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamSchedule" ADD CONSTRAINT "ExamSchedule_examNameId_fkey" FOREIGN KEY ("examNameId") REFERENCES "ExamName"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamAllocation" ADD CONSTRAINT "ExamAllocation_examNameId_fkey" FOREIGN KEY ("examNameId") REFERENCES "ExamName"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamMarks" ADD CONSTRAINT "ExamMarks_examNameId_fkey" FOREIGN KEY ("examNameId") REFERENCES "ExamName"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamMarks" ADD CONSTRAINT "ExamMarks_examTypeId_fkey" FOREIGN KEY ("examTypeId") REFERENCES "ExamType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineQuestionOption" ADD CONSTRAINT "OnlineQuestionOption_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "OnlineQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineExamQuestion" ADD CONSTRAINT "OnlineExamQuestion_examId_fkey" FOREIGN KEY ("examId") REFERENCES "OnlineExam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineExamQuestion" ADD CONSTRAINT "OnlineExamQuestion_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "OnlineQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineExamAssignment" ADD CONSTRAINT "OnlineExamAssignment_examId_fkey" FOREIGN KEY ("examId") REFERENCES "OnlineExam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineExamAttempt" ADD CONSTRAINT "OnlineExamAttempt_examId_fkey" FOREIGN KEY ("examId") REFERENCES "OnlineExam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineAttemptAnswer" ADD CONSTRAINT "OnlineAttemptAnswer_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "OnlineExamAttempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineExamIntegrityLog" ADD CONSTRAINT "OnlineExamIntegrityLog_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "OnlineExamAttempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HomeworkSubmission" ADD CONSTRAINT "HomeworkSubmission_homeworkId_fkey" FOREIGN KEY ("homeworkId") REFERENCES "Homework"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParentNoticeRead" ADD CONSTRAINT "ParentNoticeRead_noticeId_fkey" FOREIGN KEY ("noticeId") REFERENCES "ParentNotice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

