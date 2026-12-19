-- AlterTable
ALTER TABLE "OnlineQuestion" ADD COLUMN     "answerTolerance" DOUBLE PRECISION,
ADD COLUMN     "correctAnswerText" TEXT,
ADD COLUMN     "diagramCaption" TEXT,
ADD COLUMN     "matchPairs" JSONB;

-- AlterTable
ALTER TABLE "OnlineExam" ADD COLUMN     "allowGraceMarks" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "approvedBy" TEXT,
ADD COLUMN     "cancellationReason" TEXT,
ADD COLUMN     "examType" TEXT NOT NULL DEFAULT 'UNIT_TEST',
ADD COLUMN     "gradingScale" JSONB,
ADD COLUMN     "paperApprovedAt" TIMESTAMP(3),
ADD COLUMN     "paperApprovedBy" TEXT,
ADD COLUMN     "paperExtractionReport" JSONB,
ADD COLUMN     "paperVerificationStatus" TEXT NOT NULL DEFAULT 'NONE',
ADD COLUMN     "resultStatus" TEXT NOT NULL DEFAULT 'EVALUATION_PENDING',
ADD COLUMN     "resultsPublishedAt" TIMESTAMP(3),
ADD COLUMN     "resultsPublishedBy" TEXT,
ADD COLUMN     "resultsReviewedAt" TIMESTAMP(3),
ADD COLUMN     "resultsReviewedBy" TEXT,
ADD COLUMN     "workflowStage" TEXT NOT NULL DEFAULT 'DRAFT';

-- AlterTable
ALTER TABLE "OnlineExamAttempt" ADD COLUMN     "evaluatedAt" TIMESTAMP(3),
ADD COLUMN     "evaluatedBy" TEXT,
ADD COLUMN     "graceMarks" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
ADD COLUMN     "grade" TEXT,
ADD COLUMN     "lastActivityAt" TIMESTAMP(3),
ADD COLUMN     "pendingSubjectiveCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sessionToken" TEXT,
ADD COLUMN     "teacherRemarks" TEXT;

-- AlterTable
ALTER TABLE "OnlineAttemptAnswer" ADD COLUMN     "answerText" TEXT,
ADD COLUMN     "clientRevision" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "gradedBy" TEXT,
ADD COLUMN     "isManualGraded" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "matchSelections" JSONB,
ADD COLUMN     "teacherFeedback" TEXT;

-- CreateIndex
CREATE INDEX "OnlineQuestion_subject_type_status_idx" ON "OnlineQuestion"("subject", "type", "status");

-- CreateIndex
CREATE INDEX "OnlineExam_workflowStage_idx" ON "OnlineExam"("workflowStage");

-- CreateIndex
CREATE INDEX "OnlineExam_subject_standard_idx" ON "OnlineExam"("subject", "standard");

-- CreateIndex
CREATE INDEX "OnlineExamAttempt_examId_studentId_status_idx" ON "OnlineExamAttempt"("examId", "studentId", "status");

-- CreateIndex
CREATE INDEX "OnlineExamAttempt_examId_studentId_attemptNumber_idx" ON "OnlineExamAttempt"("examId", "studentId", "attemptNumber");

-- CreateIndex
CREATE INDEX "OnlineAttemptAnswer_attemptId_isAnswered_idx" ON "OnlineAttemptAnswer"("attemptId", "isAnswered");

-- CreateIndex
CREATE INDEX "OnlineAttemptAnswer_attemptId_isMarkedForReview_idx" ON "OnlineAttemptAnswer"("attemptId", "isMarkedForReview");

-- CreateIndex
CREATE INDEX "OnlineExamAuditLog_examId_timestamp_idx" ON "OnlineExamAuditLog"("examId", "timestamp");

