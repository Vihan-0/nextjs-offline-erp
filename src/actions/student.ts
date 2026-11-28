"use server";

import { z } from "zod";
import prisma from "@/lib/prisma";
import { admissionSchema } from "@/lib/validations/student";
import { encryptData, decryptData } from "@/lib/encryption";
import { saveEnclosureFile } from "@/lib/fileUpload";
import { revalidatePath } from "next/cache";
import { verifyDirectorSession } from "./auth";
import { recordAuditLogAction, recordDeletedStudentAuditEntry } from "./audit";
import { calculateCurrentClass, CURRENT_SESSION, resolveCanonicalClassName, generateIntermediateSessions, parseSessionStartYear } from "@/lib/classHierarchy";
import { normalizeSrNumber } from "@/lib/srNumber";
import { formatStudentFullName } from "@/lib/studentName";
import { getActiveSessionYear } from "@/lib/schoolSettings";
import type { StudentEditData } from "@/components/students/EditStudentModal";

// Helper to save sensitive file enclosures to private offline storage (validated, UUID-named)
async function saveFile(
  file: unknown,
  allowPdf: boolean = true,
  fieldLabel: string = "Enclosure"
): Promise<string | null> {
  return saveEnclosureFile(file, { scope: "production", allowPdf, fieldLabel });
}

export async function createStudentAction(formData: FormData) {
  try {
    // 1. Extract and validate string fields
    const rawData = {
      srNumber: formData.get("srNumber"),
      firstName: formData.get("firstName"),
      middleName: formData.get("middleName")?.toString() || undefined,
      lastName: formData.get("lastName"),
      dateOfBirth: formData.get("dateOfBirth"),
      gender: formData.get("gender"),
      bloodGroup: formData.get("bloodGroup") || undefined,
      distanceFromSchool: formData.get("distanceFromSchool") || undefined,
      religion: formData.get("religion") || undefined,
      category: formData.get("category") || undefined,
      nationality: formData.get("nationality") || undefined,
      medicalConditions: formData.get("medicalConditions") || undefined,
      allergies: formData.get("allergies") || undefined,
      fatherName: formData.get("fatherName"),
      fatherOccupation: formData.get("fatherOccupation") || undefined,
      fatherEducation: formData.get("fatherEducation") || undefined,
      fatherPhone: formData.get("fatherPhone") || undefined,
      fatherIncome: formData.get("fatherIncome") || undefined,
      motherName: formData.get("motherName"),
      motherOccupation: formData.get("motherOccupation") || undefined,
      motherEducation: formData.get("motherEducation") || undefined,
      motherPhone: formData.get("motherPhone") || undefined,
      address: formData.get("address"),
      currentAddress: formData.get("currentAddress") || undefined,
      permanentAddress: formData.get("permanentAddress") || undefined,
      parentPan: formData.get("parentPan") || undefined,
      aadharNumber: formData.get("aadharNumber") || undefined,
      penNumber: formData.get("penNumber") || undefined,
      apaarId: formData.get("apaarId") || undefined,
      fatherAadhar: formData.get("fatherAadhar") || undefined,
      motherAadhar: formData.get("motherAadhar") || undefined,
      motherIncome: formData.get("motherIncome") || undefined,
      admissionDate: formData.get("admissionDate") || undefined,
      admissionSession: formData.get("admissionSession") || formData.get("sessionYear") || undefined,
      admissionClass: formData.get("admissionClass") || formData.get("className") || undefined,
      className: formData.get("className") || "Nursery - PP3",
      sessionYear: formData.get("sessionYear") || "2026-2027",
    };

    const validatedData = admissionSchema.parse(rawData);
    const normalizedSr = normalizeSrNumber(validatedData.srNumber);

    // Cross-Session Lifetime Collision Lock:
    // Query Student table across ALL academic sessions (past, present, and future) checking exact normalized match, case-insensitive match, and trimmed strings
    const existingStudent = await prisma.student.findFirst({
      where: {
        OR: [
          { srNumber: normalizedSr },
          { srNumber: normalizedSr.toLowerCase() },
          { srNumber: validatedData.srNumber.trim() },
        ],
      },
      select: {
        srNumber: true,
        firstName: true,
        middleName: true,
        lastName: true,
        admissionSession: true,
        currentClass: true,
      },
    });

    if (existingStudent) {
      const admSession = existingStudent.admissionSession || "N/A";
      const currClass = existingStudent.currentClass || "N/A";
      const existingFullName = formatStudentFullName(
        existingStudent.firstName,
        existingStudent.middleName,
        existingStudent.lastName
      );
      return {
        success: false,
        error: `SR Number ${normalizedSr} is already permanently assigned to ${existingFullName} (Admitted in ${admSession}, Class ${currClass}). SR Numbers are globally unique and cannot be reused in any session.`,
      };
    }

    // 2. Handle files asynchronously in parallel (including separate father/mother/pancard photos + 4 misc docs)
    const [
      photoPath,
      birthCertificatePath,
      aadharCardPath,
      transferCertificatePath,
      fatherPhotoPath,
      motherPhotoPath,
      parentPanCardPath,
      parentPhotoPath,
      miscDoc1Path,
      miscDoc2Path,
      miscDoc3Path,
      miscDoc4Path,
    ] = await Promise.all([
      saveFile(formData.get("photo"), false, "Student Photo"),
      saveFile(formData.get("birthCertificate"), true, "Birth Certificate"),
      saveFile(formData.get("aadharCard"), true, "Aadhaar Card"),
      saveFile(formData.get("transferCertificate"), true, "Transfer Certificate"),
      saveFile(formData.get("fatherPhoto"), false, "Father's Photo"),
      saveFile(formData.get("motherPhoto"), false, "Mother's Photo"),
      saveFile(formData.get("parentPanCard"), true, "Parent PAN Card"),
      saveFile(formData.get("parentPhoto"), false, "Parent Photo"),
      saveFile(formData.get("miscDoc1"), true, "Miscellaneous Document 1"),
      saveFile(formData.get("miscDoc2"), true, "Miscellaneous Document 2"),
      saveFile(formData.get("miscDoc3"), true, "Miscellaneous Document 3"),
      saveFile(formData.get("miscDoc4"), true, "Miscellaneous Document 4"),
    ]);

    const resolveMiscTitle = (rawTitle: FormDataEntryValue | null, filePath: string | null, index: number): string | null => {
      const trimmed = typeof rawTitle === "string" ? rawTitle.trim() : "";
      if (trimmed) return trimmed;
      return filePath ? `Miscellaneous Document ${index}` : null;
    };

    const miscDoc1Title = resolveMiscTitle(formData.get("miscDoc1Title"), miscDoc1Path, 1);
    const miscDoc2Title = resolveMiscTitle(formData.get("miscDoc2Title"), miscDoc2Path, 2);
    const miscDoc3Title = resolveMiscTitle(formData.get("miscDoc3Title"), miscDoc3Path, 3);
    const miscDoc4Title = resolveMiscTitle(formData.get("miscDoc4Title"), miscDoc4Path, 4);

    const normalizedMiddleName =
      validatedData.middleName && validatedData.middleName.trim()
        ? validatedData.middleName.trim().toUpperCase()
        : null;

    // Encrypt sensitive parent PAN number before storage
    const encryptedPan = validatedData.parentPan && validatedData.parentPan.trim()
      ? encryptData(validatedData.parentPan.trim().toUpperCase())
      : null;

    // Encrypt Aadhaar & APAAR numbers consistently at rest
    const encryptedAadhar = validatedData.aadharNumber && validatedData.aadharNumber.trim()
      ? encryptData(validatedData.aadharNumber.replace(/\s/g, ""))
      : null;

    const encryptedApaar = validatedData.apaarId && validatedData.apaarId.trim()
      ? encryptData(validatedData.apaarId.replace(/\s/g, ""))
      : null;

    const encryptedFatherAadhar = validatedData.fatherAadhar && validatedData.fatherAadhar.trim()
      ? encryptData(validatedData.fatherAadhar.replace(/\s/g, ""))
      : null;

    const encryptedMotherAadhar = validatedData.motherAadhar && validatedData.motherAadhar.trim()
      ? encryptData(validatedData.motherAadhar.replace(/\s/g, ""))
      : null;

    const activeSessionYear = await getActiveSessionYear();
    // Calculate admission and current class
    const admissionClassName = validatedData.admissionClass || validatedData.className || "Nursery - PP3";
    const admissionSession = validatedData.admissionSession || validatedData.sessionYear || activeSessionYear;
    const computedCurrentClass = calculateCurrentClass(
      admissionClassName,
      admissionSession,
      activeSessionYear
    );
    const canonicalAdmissionClass = resolveCanonicalClassName(admissionClassName);

    const generatedSessions = generateIntermediateSessions(
      canonicalAdmissionClass,
      admissionSession,
      activeSessionYear
    );

    const sessionsToCreate = generatedSessions.map((s) => ({
      sessionYear: s.sessionYear,
      className: s.className,
      resultStatus: s.sessionYear === activeSessionYear ? "Enrolled" : "Promoted",
    }));

    const cleanPermanentAddress = validatedData.permanentAddress || validatedData.address;
    const cleanCurrentAddress = validatedData.currentAddress || cleanPermanentAddress;

    // 3. Save to database using atomic Prisma transaction
    const student = await prisma.$transaction(async (tx) => {
      return await tx.student.create({
        data: {
          srNumber: normalizedSr,
          firstName: validatedData.firstName.toUpperCase().trim(),
          middleName: normalizedMiddleName,
          lastName: validatedData.lastName.toUpperCase().trim(),
          dateOfBirth: new Date(validatedData.dateOfBirth),
          gender: validatedData.gender,
          bloodGroup: validatedData.bloodGroup || null,
          distanceFromSchool: validatedData.distanceFromSchool
            ? parseFloat(validatedData.distanceFromSchool)
            : null,
          religion: validatedData.religion || null,
          category: validatedData.category || null,
          nationality: validatedData.nationality || "Indian",
          penNumber: validatedData.penNumber?.trim() || null,
          apaarId: encryptedApaar,
          aadharNumber: encryptedAadhar,
          motherIncome: validatedData.motherIncome || null,
          currentAddress: cleanCurrentAddress || null,
          permanentAddress: cleanPermanentAddress || null,
          admissionDate: validatedData.admissionDate ? new Date(validatedData.admissionDate) : new Date(),
          admissionSession,
          admissionClass: canonicalAdmissionClass,
          currentClass: computedCurrentClass,
          photoPath,
          birthCertificatePath,
          aadharCardPath,
          transferCertificatePath,
          parentPanCardPath: parentPanCardPath || null,
          miscDoc1Title,
          miscDoc1Path,
          miscDoc2Title,
          miscDoc2Path,
          miscDoc3Title,
          miscDoc3Path,
          miscDoc4Title,
          miscDoc4Path,
          medicalConditions: validatedData.medicalConditions || null,
          allergies: validatedData.allergies || null,
          recordStatus: "PENDING", // Maker-Checker clearance queue
          academicSessions: {
            create: sessionsToCreate,
          },
          parents: {
            create: [
              {
                relationType: "Father",
                firstName: validatedData.fatherName.split(" ")[0] || "",
                lastName: validatedData.fatherName.split(" ").slice(1).join(" ") || "",
                occupation: validatedData.fatherOccupation || null,
                educationQualification: validatedData.fatherEducation || null,
                phoneNumber: validatedData.fatherPhone || null,
                annualIncome: validatedData.fatherIncome
                  ? parseFloat(validatedData.fatherIncome)
                  : null,
                address: cleanPermanentAddress,
                aadharNumber: encryptedFatherAadhar,
                panNumber: encryptedPan,
                panCardPath: parentPanCardPath || null,
                fatherPhotoPath: fatherPhotoPath || parentPhotoPath || null,
                parentPhotoPath: fatherPhotoPath || parentPhotoPath || null,
              },
              {
                relationType: "Mother",
                firstName: validatedData.motherName.split(" ")[0] || "",
                lastName: validatedData.motherName.split(" ").slice(1).join(" ") || "",
                occupation: validatedData.motherOccupation || null,
                educationQualification: validatedData.motherEducation || null,
                phoneNumber: validatedData.motherPhone || null,
                annualIncome: validatedData.motherIncome && !isNaN(parseFloat(validatedData.motherIncome))
                  ? parseFloat(validatedData.motherIncome)
                  : null,
                address: cleanPermanentAddress,
                aadharNumber: encryptedMotherAadhar,
                panNumber: encryptedPan,
                panCardPath: parentPanCardPath || null,
                motherPhotoPath: motherPhotoPath || parentPhotoPath || null,
                parentPhotoPath: motherPhotoPath || parentPhotoPath || null,
              },
            ],
          },
        },
        include: {
          academicSessions: true,
          parents: true,
        },
      });
    });

    // 4. Record audit log for Maker-Checker admission queue
    await recordAuditLogAction({
      actionType: "ADMISSION_SUBMITTED",
      studentSrNumber: student.srNumber,
      prefix: "ADM",
      details: {
        admittedClass: canonicalAdmissionClass,
        currentClass: computedCurrentClass,
        sessionYear: validatedData.sessionYear || "2026-2027",
        submittedAt: new Date().toISOString(),
        status: "PENDING_DIRECTOR_CLEARANCE",
      },
    });

    revalidatePath("/admission");
    revalidatePath("/directory");
    revalidatePath("/");
    revalidatePath("/registers/data-entry");
    revalidatePath("/director-dashboard");

    const createdFullName = formatStudentFullName(
      student.firstName,
      student.middleName,
      student.lastName
    );

    return {
      success: true,
      message: `Student ${createdFullName} (S.R. No: ${student.srNumber}) registered! Awaiting Director clearance in Maker-Checker queue.`,
      data: {
        srNumber: student.srNumber,
        fullName: createdFullName,
        className: validatedData.className || canonicalAdmissionClass,
        sessionYear: validatedData.sessionYear || activeSessionYear,
        id: student.id,
      },
    };
  } catch (error: unknown) {
    console.error("Failed to create student:", error);
    if (error instanceof z.ZodError) {
      return { success: false, error: error.issues[0]?.message || "Validation failed." };
    }
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Failed to save student record. Please check your inputs and try again.",
    };
  }
}

/**
 * Handles student deletion with Maker-Checker governance.
 * If Director is authenticated, executes permanent cascade deletion.
 * If standard staff, queues deletion as PENDING_DELETION for Director confirmation.
 */
export async function deleteStudentAction(srNumber: string, reason?: string) {
  try {
    if (!srNumber || !srNumber.trim()) {
      return { success: false, error: "Scholar Register Number is required for deletion." };
    }

    const cleanSr = srNumber.trim().toUpperCase();

    // Verify student exists
    const existing = await prisma.student.findFirst({
      where: {
        OR: [
          { srNumber: cleanSr },
          { srNumber: cleanSr.toLowerCase() },
          { srNumber: srNumber.trim() },
        ],
      },
    });

    if (!existing) {
      return { success: false, error: `Student with S.R. Number "${cleanSr}" not found in database.` };
    }

    const existingFullName = formatStudentFullName(
      existing.firstName,
      existing.middleName,
      existing.lastName
    );

    const isDirector = await verifyDirectorSession();

    if (isDirector) {
      // Director session active: execute permanent cascade deletion
      await prisma.student.delete({
        where: { id: existing.id },
      });

      // Persist permanent deletion audit entry to offline JSONL ledger (Student FK target no longer exists)
      await recordDeletedStudentAuditEntry({
        studentSrNumber: cleanSr,
        studentName: existingFullName,
        deletedBy: "Director (Executive Key)",
        reason: reason || "Permanent record removal",
      });

      revalidatePath("/directory");
      revalidatePath("/");
      revalidatePath("/registers/data-entry");
      revalidatePath("/director-dashboard");
      revalidatePath("/approvals");

      return {
        success: true,
        message: `Director authorization granted: Scholar "${cleanSr}" (${existingFullName}) has been permanently deleted from the database.`,
      };
    } else {
      // Maker-Checker: Create an Edit Request for Director Approval
      const proposedData = JSON.stringify({
        _editType: "DELETE_STUDENT",
        reason: reason || "Staff requested permanent record removal",
      });

      const stagedRequest = await prisma.$transaction(async (tx) => {
        const request = await tx.studentEditRequest.create({
          data: {
            studentSrNumber: existing.srNumber,
            changeType: "DELETE_STUDENT",
            proposedData,
            status: "PENDING",
            submittedBy: "Staff Member",
          },
        });

        await tx.student.update({
          where: { id: existing.id },
          data: { recordStatus: "PENDING_DELETION" },
        });

        return request;
      });

      // Record audit log outside transaction to avoid SQLite write-lock deadlocks
      await recordAuditLogAction({
        actionType: "EDIT_REQUEST_SUBMITTED",
        studentSrNumber: existing.srNumber,
        prefix: "ESTG",
        details: {
          requestId: stagedRequest.id,
          editType: "DELETE_STUDENT",
          status: "PENDING_DIRECTOR_APPROVAL",
          reason: reason || "Staff requested permanent record removal",
          studentName: existingFullName,
        },
      });

      revalidatePath("/directory");
      revalidatePath("/");
      revalidatePath("/registers/data-entry");
      revalidatePath("/director-dashboard");
      revalidatePath("/approvals");

      return {
        success: true,
        message: `Delete request submitted to Director's Desk for Scholar "${cleanSr}". Pending authorization.`,
      };
    }
  } catch (error: unknown) {
    console.error("Failed to process student deletion:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to process student deletion.",
    };
  }
}

/**
 * Handles updating student details with Maker-Checker governance.
 * Allows fixing misspelled names, updating demographics, parent information, and document enclosures.
 * 
 * STAGING ISOLATION (Task 5):
 *   - If Director is authenticated, immediately applies changes to the live Student record.
 *   - If standard staff, saves files to temp/, creates a StudentEditRequest with the proposed
 *     changes as a JSON payload, and leaves the live Student record UNTOUCHED.
 */
export async function updateStudentAction(formData: FormData) {
  try {
    const rawSr = formData.get("srNumber")?.toString().trim();
    if (!rawSr) {
      return { success: false, error: "Scholar Register Number is required." };
    }
    const srNumber = rawSr.toUpperCase();

    const existingStudent = await prisma.student.findFirst({
      where: {
        OR: [
          { srNumber },
          { srNumber: rawSr },
          { srNumber: rawSr.toLowerCase() },
        ],
      },
      include: {
        parents: true,
        academicSessions: { orderBy: { createdAt: "desc" } },
      },
    });

    if (!existingStudent) {
      return { success: false, error: `Student with S.R. Number "${srNumber}" not found.` };
    }

    if (existingStudent.recordStatus === "TC_ISSUED") {
      return {
        success: false,
        error: "This student's Transfer Certificate has been issued. Their academic record is permanently frozen in the TC Register and cannot be modified.",
      };
    }

    // Extract updated fields
    const firstName = formData.get("firstName")?.toString().trim().toUpperCase() || existingStudent.firstName;
    const middleNameRaw = formData.get("middleName");
    const middleName =
      middleNameRaw !== null
        ? middleNameRaw.toString().trim().toUpperCase() || null
        : existingStudent.middleName;
    const lastName = formData.get("lastName")?.toString().trim().toUpperCase() || existingStudent.lastName;
    const updatedFullName = formatStudentFullName(firstName, middleName, lastName);

    const resolveUpdatedMiscTitle = (
      rawVal: FormDataEntryValue | null,
      existingTitle: string | null,
      hasNewFile: boolean,
      index: number
    ): string | null => {
      if (rawVal !== null) {
        const trimmed = rawVal.toString().trim();
        if (trimmed) return trimmed;
        return hasNewFile ? `Miscellaneous Document ${index}` : null;
      }
      return existingTitle || (hasNewFile ? `Miscellaneous Document ${index}` : null);
    };
    const dobRaw = formData.get("dateOfBirth")?.toString();
    const dateOfBirth = dobRaw ? new Date(dobRaw) : existingStudent.dateOfBirth;
    const gender = formData.get("gender")?.toString() || existingStudent.gender;
    const bloodGroup = formData.get("bloodGroup")?.toString() || existingStudent.bloodGroup;
    const religion = formData.get("religion")?.toString() || existingStudent.religion;
    const category = formData.get("category")?.toString() || existingStudent.category;
    const nationality = formData.get("nationality")?.toString() || existingStudent.nationality;
    const medicalConditions = formData.get("medicalConditions")?.toString() || existingStudent.medicalConditions;
    const allergies = formData.get("allergies")?.toString() || existingStudent.allergies;
    const distRaw = formData.get("distanceFromSchool")?.toString();
    const distanceFromSchool = distRaw ? parseFloat(distRaw) : existingStudent.distanceFromSchool;

    // Expanded Identifiers & Admission Tracking
    const penNumberRaw = formData.get("penNumber")?.toString().trim();
    const penNumber = penNumberRaw !== undefined ? (penNumberRaw || null) : existingStudent.penNumber;
    const apaarIdRaw = formData.get("apaarId")?.toString().trim();
    const admissionDateRaw = formData.get("admissionDate")?.toString();
    const admissionDate = admissionDateRaw ? new Date(admissionDateRaw) : existingStudent.admissionDate;
    const admissionClass = formData.get("admissionClass")?.toString().trim() || existingStudent.admissionClass;
    const admissionSession = formData.get("admissionSession")?.toString().trim() || existingStudent.admissionSession;

    // Address & Income
    const permanentAddress = formData.get("permanentAddress")?.toString().trim() || formData.get("address")?.toString().trim() || existingStudent.permanentAddress;
    const currentAddress = formData.get("currentAddress")?.toString().trim() || existingStudent.currentAddress || permanentAddress;
    const address = permanentAddress || currentAddress || existingStudent.permanentAddress || "";
    const aadharNumberRaw = formData.get("aadharNumber")?.toString().trim();
    const motherIncomeRaw = formData.get("motherIncome")?.toString();
    const motherIncome = motherIncomeRaw !== undefined ? motherIncomeRaw : existingStudent.motherIncome;

    // Parent information
    const fatherName = formData.get("fatherName")?.toString().trim();
    const fatherPhone = formData.get("fatherPhone")?.toString().trim();
    const fatherOccupation = formData.get("fatherOccupation")?.toString().trim();
    const fatherEducation = formData.get("fatherEducation")?.toString().trim();
    const fatherIncomeRaw = formData.get("fatherIncome")?.toString();
    const fatherIncome = fatherIncomeRaw ? parseFloat(fatherIncomeRaw) : undefined;
    const fatherAadharRaw = formData.get("fatherAadhar")?.toString().trim();

    const motherName = formData.get("motherName")?.toString().trim();
    const motherPhone = formData.get("motherPhone")?.toString().trim();
    const motherOccupation = formData.get("motherOccupation")?.toString().trim();
    const motherEducation = formData.get("motherEducation")?.toString().trim();
    const motherAadharRaw = formData.get("motherAadhar")?.toString().trim();

    const parentPanRaw = formData.get("parentPan")?.toString().trim();
    const className = formData.get("className")?.toString().trim();
    const sessionYear = formData.get("sessionYear")?.toString().trim();

    const isDirector = await verifyDirectorSession();

    if (isDirector) {
      // ═══════════════════════════════════════════════════════════════
      // DIRECTOR PATH: Immediately apply changes to the live record
      // ═══════════════════════════════════════════════════════════════

      // Check for new file enclosures (save to live storage)
      const [
        newPhoto, newBirthCert, newAadhar, newTC,
        newFatherPhoto, newMotherPhoto, newPanCard,
        newMiscDoc1, newMiscDoc2, newMiscDoc3, newMiscDoc4,
      ] = await Promise.all([
        saveFile(formData.get("photo"), false, "Student Photo"),
        saveFile(formData.get("birthCertificate"), true, "Birth Certificate"),
        saveFile(formData.get("aadharCard"), true, "Aadhaar Card"),
        saveFile(formData.get("transferCertificate"), true, "Transfer Certificate"),
        saveFile(formData.get("fatherPhoto"), false, "Father's Photo"),
        saveFile(formData.get("motherPhoto"), false, "Mother's Photo"),
        saveFile(formData.get("parentPanCard"), true, "Parent PAN Card"),
        saveFile(formData.get("miscDoc1"), true, "Miscellaneous Document 1"),
        saveFile(formData.get("miscDoc2"), true, "Miscellaneous Document 2"),
        saveFile(formData.get("miscDoc3"), true, "Miscellaneous Document 3"),
        saveFile(formData.get("miscDoc4"), true, "Miscellaneous Document 4"),
      ]);

      const miscDoc1Title = resolveUpdatedMiscTitle(formData.get("miscDoc1Title"), existingStudent.miscDoc1Title, Boolean(newMiscDoc1), 1);
      const miscDoc2Title = resolveUpdatedMiscTitle(formData.get("miscDoc2Title"), existingStudent.miscDoc2Title, Boolean(newMiscDoc2), 2);
      const miscDoc3Title = resolveUpdatedMiscTitle(formData.get("miscDoc3Title"), existingStudent.miscDoc3Title, Boolean(newMiscDoc3), 3);
      const miscDoc4Title = resolveUpdatedMiscTitle(formData.get("miscDoc4Title"), existingStudent.miscDoc4Title, Boolean(newMiscDoc4), 4);

      // Encrypt sensitive identifiers
      const encryptedAadhar = aadharNumberRaw
        ? encryptData(aadharNumberRaw.replace(/\s/g, ""))
        : existingStudent.aadharNumber;
        
      const encryptedApaar = apaarIdRaw !== undefined
        ? (apaarIdRaw ? encryptData(apaarIdRaw.replace(/\s/g, "")) : null)
        : existingStudent.apaarId;

      const encryptedFatherAadhar = fatherAadharRaw
        ? encryptData(fatherAadharRaw.replace(/\s/g, ""))
        : undefined;

      const encryptedMotherAadhar = motherAadharRaw
        ? encryptData(motherAadharRaw.replace(/\s/g, ""))
        : undefined;

      const encryptedPan = parentPanRaw
        ? encryptData(parentPanRaw.toUpperCase())
        : undefined;

      await prisma.$transaction(async (tx) => {
        await tx.student.update({
          where: { srNumber: existingStudent.srNumber },
          data: {
            firstName, middleName, lastName, dateOfBirth, gender, bloodGroup,
            distanceFromSchool, religion, category, nationality,
            medicalConditions, allergies,
            currentAddress, permanentAddress,
            penNumber,
            apaarId: encryptedApaar,
            aadharNumber: encryptedAadhar,
            admissionDate,
            admissionClass,
            admissionSession,
            currentClass: className || existingStudent.currentClass,
            motherIncome,
            recordStatus: "APPROVED",
            photoPath: newPhoto || existingStudent.photoPath,
            birthCertificatePath: newBirthCert || existingStudent.birthCertificatePath,
            aadharCardPath: newAadhar || existingStudent.aadharCardPath,
            transferCertificatePath: newTC || existingStudent.transferCertificatePath,
            parentPanCardPath: newPanCard || existingStudent.parentPanCardPath,
            miscDoc1Title,
            miscDoc1Path: newMiscDoc1 || existingStudent.miscDoc1Path,
            miscDoc2Title,
            miscDoc2Path: newMiscDoc2 || existingStudent.miscDoc2Path,
            miscDoc3Title,
            miscDoc3Path: newMiscDoc3 || existingStudent.miscDoc3Path,
            miscDoc4Title,
            miscDoc4Path: newMiscDoc4 || existingStudent.miscDoc4Path,
          },
        });

        // Update or Create Father
        const father = existingStudent.parents.find((p) => p.relationType?.toLowerCase() === "father");
        if (father) {
          await tx.parent.update({
            where: { id: father.id },
            data: {
              firstName: fatherName ? fatherName.split(" ")[0] : father.firstName,
              lastName: fatherName ? fatherName.split(" ").slice(1).join(" ") : father.lastName,
              phoneNumber: fatherPhone !== undefined ? fatherPhone : father.phoneNumber,
              occupation: fatherOccupation !== undefined ? fatherOccupation : father.occupation,
              educationQualification: fatherEducation !== undefined ? fatherEducation : father.educationQualification,
              annualIncome: fatherIncome !== undefined ? fatherIncome : father.annualIncome,
              address: address || father.address,
              aadharNumber: encryptedFatherAadhar !== undefined ? encryptedFatherAadhar : father.aadharNumber,
              panNumber: encryptedPan !== undefined ? encryptedPan : father.panNumber,
              panCardPath: newPanCard || father.panCardPath,
              fatherPhotoPath: newFatherPhoto || father.fatherPhotoPath,
              parentPhotoPath: newFatherPhoto || father.parentPhotoPath,
            },
          });
        } else if (fatherName) {
          await tx.parent.create({
            data: {
              studentSrNumber: existingStudent.srNumber,
              relationType: "Father",
              firstName: (fatherName || "").trim().split(" ")[0] || "Father",
              lastName: (fatherName || "").trim().split(" ").slice(1).join(" ") || "",
              phoneNumber: fatherPhone || null,
              occupation: fatherOccupation || null,
              educationQualification: fatherEducation || null,
              annualIncome: fatherIncome || null,
              address: address || null,
              aadharNumber: encryptedFatherAadhar || null,
              panNumber: encryptedPan || null,
              panCardPath: newPanCard || null,
              fatherPhotoPath: newFatherPhoto || null,
              parentPhotoPath: newFatherPhoto || null,
            },
          });
        }

        // Update or Create Mother
        const mother = existingStudent.parents.find((p) => p.relationType?.toLowerCase() === "mother");
        if (mother) {
          await tx.parent.update({
            where: { id: mother.id },
            data: {
              firstName: motherName ? motherName.split(" ")[0] : mother.firstName,
              lastName: motherName ? motherName.split(" ").slice(1).join(" ") : mother.lastName,
              phoneNumber: motherPhone !== undefined ? motherPhone : mother.phoneNumber,
              occupation: motherOccupation !== undefined ? motherOccupation : mother.occupation,
              educationQualification: motherEducation !== undefined ? motherEducation : mother.educationQualification,
              annualIncome: motherIncomeRaw && !isNaN(parseFloat(motherIncomeRaw)) ? parseFloat(motherIncomeRaw) : mother.annualIncome,
              address: address || mother.address,
              aadharNumber: encryptedMotherAadhar !== undefined ? encryptedMotherAadhar : mother.aadharNumber,
              panNumber: encryptedPan !== undefined ? encryptedPan : mother.panNumber,
              panCardPath: newPanCard || mother.panCardPath,
              motherPhotoPath: newMotherPhoto || mother.motherPhotoPath,
              parentPhotoPath: newMotherPhoto || mother.parentPhotoPath,
            },
          });
        } else if (motherName) {
          await tx.parent.create({
            data: {
              studentSrNumber: existingStudent.srNumber,
              relationType: "Mother",
              firstName: (motherName || "").trim().split(" ")[0] || "Mother",
              lastName: (motherName || "").trim().split(" ").slice(1).join(" ") || "",
              phoneNumber: motherPhone || null,
              occupation: motherOccupation || null,
              educationQualification: motherEducation || null,
              annualIncome: motherIncomeRaw && !isNaN(parseFloat(motherIncomeRaw)) ? parseFloat(motherIncomeRaw) : null,
              address: address || null,
              aadharNumber: encryptedMotherAadhar || null,
              panNumber: encryptedPan || null,
              panCardPath: newPanCard || null,
              motherPhotoPath: newMotherPhoto || null,
              parentPhotoPath: newMotherPhoto || null,
            },
          });
        }

        // Update Academic Session (Chronologically latest active session)
        if (className || sessionYear) {
          const sortedSessions = [...existingStudent.academicSessions].sort((a, b) => {
            const yA = parseSessionStartYear(a.sessionYear) ?? 0;
            const yB = parseSessionStartYear(b.sessionYear) ?? 0;
            if (yA !== yB) return yB - yA;
            return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
          });
          const latestSession = sortedSessions[0];
          if (latestSession) {
            await tx.academicSession.update({
              where: { id: latestSession.id },
              data: {
                className: className || latestSession.className,
                sessionYear: sessionYear || latestSession.sessionYear,
              },
            });
          } else {
            await tx.academicSession.create({
              data: {
                studentSrNumber: existingStudent.srNumber,
                className: className || "Nursery - PP3",
                sessionYear: sessionYear || "2026-2027",
                resultStatus: "Enrolled",
              },
            });
          }
        }
      });

      await recordAuditLogAction({
        actionType: "DIRECTOR_STUDENT_UPDATED",
        studentSrNumber: existingStudent.srNumber,
        prefix: "EDT-OK",
        details: {
          studentSrNumber: existingStudent.srNumber,
          fullName: updatedFullName,
          updatedBy: "Director (Executive Key)",
          status: "APPROVED_IMMEDIATELY",
          timestamp: new Date().toISOString(),
        },
      });

      revalidatePath(`/students/${encodeURIComponent(existingStudent.srNumber)}`);
      revalidatePath(`/students/${encodeURIComponent(existingStudent.srNumber)}/sr-front-page`);
      revalidatePath(`/students/${encodeURIComponent(existingStudent.srNumber)}/sr-back-page`);
      revalidatePath(`/students/${encodeURIComponent(existingStudent.srNumber)}/id-card`);
      revalidatePath(`/students/${encodeURIComponent(existingStudent.srNumber)}/transfer-certificate`);
      revalidatePath(`/students/${encodeURIComponent(existingStudent.srNumber)}/admission-form`);
      revalidatePath(`/students/${encodeURIComponent(existingStudent.srNumber)}/report-cards/pre-primary`);
      revalidatePath(`/students/${encodeURIComponent(existingStudent.srNumber)}/report-cards/lower-primary`);
      revalidatePath(`/students/${encodeURIComponent(existingStudent.srNumber)}/report-cards/mid-levels`);
      revalidatePath(`/students/${encodeURIComponent(existingStudent.srNumber)}/report-cards/class-ix`);
      revalidatePath("/directory");
      revalidatePath("/director-dashboard");
      revalidatePath("/registers/data-entry");
      revalidatePath("/");

      return {
        success: true,
        message: `Scholar "${existingStudent.srNumber}" (${updatedFullName}) details updated immediately with Director Master Authorization.`,
      };
    } else {
      // ═══════════════════════════════════════════════════════════════
      // STAFF PATH (Task 5): Stage edits as a PENDING request
      // Do NOT overwrite the live Student record.
      // ═══════════════════════════════════════════════════════════════

      // Save new files to TEMP directory (not production)
      const [
        newPhoto, newBirthCert, newAadhar, newTC,
        newFatherPhoto, newMotherPhoto, newPanCard,
        newMiscDoc1, newMiscDoc2, newMiscDoc3, newMiscDoc4,
      ] = await Promise.all([
        saveFileTmp(formData.get("photo"), false, "Student Photo"),
        saveFileTmp(formData.get("birthCertificate"), true, "Birth Certificate"),
        saveFileTmp(formData.get("aadharCard"), true, "Aadhaar Card"),
        saveFileTmp(formData.get("transferCertificate"), true, "Transfer Certificate"),
        saveFileTmp(formData.get("fatherPhoto"), false, "Father's Photo"),
        saveFileTmp(formData.get("motherPhoto"), false, "Mother's Photo"),
        saveFileTmp(formData.get("parentPanCard"), true, "Parent PAN Card"),
        saveFileTmp(formData.get("miscDoc1"), true, "Miscellaneous Document 1"),
        saveFileTmp(formData.get("miscDoc2"), true, "Miscellaneous Document 2"),
        saveFileTmp(formData.get("miscDoc3"), true, "Miscellaneous Document 3"),
        saveFileTmp(formData.get("miscDoc4"), true, "Miscellaneous Document 4"),
      ]);

      const miscDoc1Title = resolveUpdatedMiscTitle(formData.get("miscDoc1Title"), existingStudent.miscDoc1Title, Boolean(newMiscDoc1), 1);
      const miscDoc2Title = resolveUpdatedMiscTitle(formData.get("miscDoc2Title"), existingStudent.miscDoc2Title, Boolean(newMiscDoc2), 2);
      const miscDoc3Title = resolveUpdatedMiscTitle(formData.get("miscDoc3Title"), existingStudent.miscDoc3Title, Boolean(newMiscDoc3), 3);
      const miscDoc4Title = resolveUpdatedMiscTitle(formData.get("miscDoc4Title"), existingStudent.miscDoc4Title, Boolean(newMiscDoc4), 4);

      // Build the proposed data JSON payload with all fields preserved
      const proposedData: Record<string, unknown> = {
        firstName, middleName, lastName,
        dateOfBirth: dobRaw || null,
        gender, bloodGroup, distanceFromSchool,
        religion, category, nationality,
        medicalConditions, allergies,
        currentAddress, permanentAddress,
        penNumber: penNumberRaw || null,
        apaarId: apaarIdRaw || null,
        aadharNumber: aadharNumberRaw || null,
        admissionDate: admissionDateRaw || null,
        admissionClass: admissionClass || null,
        admissionSession: admissionSession || null,
        motherIncome: motherIncomeRaw || null,
        fatherName, fatherPhone, fatherOccupation, fatherEducation,
        fatherIncome: fatherIncomeRaw || null,
        fatherAadhar: fatherAadharRaw || null,
        motherName, motherPhone, motherOccupation, motherEducation,
        motherAadhar: motherAadharRaw || null,
        parentPan: parentPanRaw || null,
        address,
        className, sessionYear,
        miscDoc1Title,
        miscDoc2Title,
        miscDoc3Title,
        miscDoc4Title,
      };

      // Build attached files map
      const attachedFiles: { fieldName: string; tempPath: string }[] = [];
      if (newPhoto) attachedFiles.push({ fieldName: "photoPath", tempPath: newPhoto });
      if (newBirthCert) attachedFiles.push({ fieldName: "birthCertificatePath", tempPath: newBirthCert });
      if (newAadhar) attachedFiles.push({ fieldName: "aadharCardPath", tempPath: newAadhar });
      if (newTC) attachedFiles.push({ fieldName: "transferCertificatePath", tempPath: newTC });
      if (newFatherPhoto) attachedFiles.push({ fieldName: "fatherPhotoPath", tempPath: newFatherPhoto });
      if (newMotherPhoto) attachedFiles.push({ fieldName: "motherPhotoPath", tempPath: newMotherPhoto });
      if (newPanCard) attachedFiles.push({ fieldName: "parentPanCardPath", tempPath: newPanCard });
      if (newMiscDoc1) attachedFiles.push({ fieldName: "miscDoc1Path", tempPath: newMiscDoc1 });
      if (newMiscDoc2) attachedFiles.push({ fieldName: "miscDoc2Path", tempPath: newMiscDoc2 });
      if (newMiscDoc3) attachedFiles.push({ fieldName: "miscDoc3Path", tempPath: newMiscDoc3 });
      if (newMiscDoc4) attachedFiles.push({ fieldName: "miscDoc4Path", tempPath: newMiscDoc4 });

      // Create staging request — live data stays UNTOUCHED
      await prisma.studentEditRequest.create({
        data: {
          studentSrNumber: existingStudent.srNumber,
          proposedData: JSON.stringify(proposedData),
          attachedFiles: attachedFiles.length > 0 ? JSON.stringify(attachedFiles) : null,
          status: "PENDING",
          submittedBy: "Staff Faculty",
        },
      });

      await recordAuditLogAction({
        actionType: "STUDENT_UPDATE_REQUESTED",
        studentSrNumber: existingStudent.srNumber,
        prefix: "EDT-REQ",
        details: {
          studentSrNumber: existingStudent.srNumber,
          fullName: updatedFullName,
          updatedBy: "Staff Faculty",
          status: "PENDING_DIRECTOR_APPROVAL",
          timestamp: new Date().toISOString(),
        },
      });

      revalidatePath(`/students/${encodeURIComponent(existingStudent.srNumber)}`);
      revalidatePath("/directory");
      revalidatePath("/director-dashboard");
      revalidatePath("/approvals");
      revalidatePath("/");

      return {
        success: true,
        message: `Scholar "${existingStudent.srNumber}" (${updatedFullName}) update request submitted to Director's Governance Desk for Maker-Checker approval. The live record remains unchanged until approved.`,
      };
    }
  } catch (error: unknown) {
    console.error("Failed to update student details:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to update student details.",
    };
  }
}

// Helper to save files to TEMP directory for staging (validated, UUID-named)
async function saveFileTmp(
  file: unknown,
  allowPdf: boolean = true,
  fieldLabel: string = "Enclosure"
): Promise<string | null> {
  return saveEnclosureFile(file, { scope: "temp", allowPdf, fieldLabel });
}

/**
 * Loads the complete student record (with safely decrypted credentials) for EditStudentModal.
 * Prevents Directory quick-edit from overwriting unloaded fields with defaults/blanks.
 */
export async function getStudentEditDataAction(
  srNumber: string
): Promise<{ success: boolean; data?: StudentEditData; error?: string }> {
  try {
    const rawSr = srNumber?.trim();
    if (!rawSr) {
      return { success: false, error: "Scholar Register Number is required." };
    }

    const student = await prisma.student.findFirst({
      where: {
        OR: [
          { srNumber: rawSr },
          { srNumber: rawSr.toUpperCase() },
          { srNumber: rawSr.toLowerCase() },
        ],
      },
      include: {
        parents: true,
        academicSessions: {
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!student) {
      return { success: false, error: `Student "${rawSr}" not found.` };
    }

    const father = student.parents.find((p) => p.relationType?.toLowerCase() === "father");
    const mother = student.parents.find((p) => p.relationType?.toLowerCase() === "mother");
    const primaryParent = father || mother || student.parents[0];

    const sortedSessions = [...student.academicSessions].sort((a, b) => {
      const yA = parseSessionStartYear(a.sessionYear) ?? 0;
      const yB = parseSessionStartYear(b.sessionYear) ?? 0;
      if (yA !== yB) return yB - yA;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
    const latestSession = sortedSessions[0];

    const className =
      student.currentClass || latestSession?.className || student.admissionClass || "Nursery - PP3";
    const sessionYear =
      latestSession?.sessionYear || student.admissionSession || CURRENT_SESSION;

    const decryptedStudentAadhar = student.aadharNumber ? decryptData(student.aadharNumber) : null;
    const decryptedApaar = student.apaarId ? decryptData(student.apaarId) : null;
    const decryptedFatherAadhar = father?.aadharNumber ? decryptData(father.aadharNumber) : null;
    const decryptedMotherAadhar = mother?.aadharNumber ? decryptData(mother.aadharNumber) : null;
    const rawPan = father?.panNumber || mother?.panNumber || primaryParent?.panNumber;
    const decryptedParentPan = rawPan ? decryptData(rawPan) : null;

    const data: StudentEditData = {
      srNumber: student.srNumber,
      firstName: student.firstName,
      middleName: student.middleName,
      lastName: student.lastName,
      dateOfBirth: student.dateOfBirth ? student.dateOfBirth.toISOString() : null,
      gender: student.gender,
      bloodGroup: student.bloodGroup,
      distanceFromSchool: student.distanceFromSchool,
      religion: student.religion,
      category: student.category,
      nationality: student.nationality,
      medicalConditions: student.medicalConditions,
      allergies: student.allergies,
      className,
      sessionYear,
      admissionDate: student.admissionDate ? student.admissionDate.toISOString() : null,
      admissionClass: student.admissionClass,
      admissionSession: student.admissionSession,
      aadharNumber: decryptedStudentAadhar,
      penNumber: student.penNumber,
      apaarId: decryptedApaar,
      motherIncome: student.motherIncome,
      currentAddress: student.currentAddress,
      permanentAddress: student.permanentAddress,
      fatherName: father ? `${father.firstName} ${father.lastName}`.trim() : "",
      fatherPhone: father?.phoneNumber,
      fatherOccupation: father?.occupation,
      fatherEducation: father?.educationQualification,
      fatherIncome: father?.annualIncome,
      fatherAadhar: decryptedFatherAadhar,
      motherName: mother ? `${mother.firstName} ${mother.lastName}`.trim() : "",
      motherPhone: mother?.phoneNumber,
      motherOccupation: mother?.occupation,
      motherEducation: mother?.educationQualification,
      motherAadhar: decryptedMotherAadhar,
      parentPan: decryptedParentPan,
      address:
        student.currentAddress ||
        student.permanentAddress ||
        father?.address ||
        mother?.address ||
        primaryParent?.address,
      photoPath: student.photoPath,
      transferCertificatePath: student.transferCertificatePath,
      miscDoc1Title: student.miscDoc1Title,
      miscDoc1Path: student.miscDoc1Path,
      miscDoc2Title: student.miscDoc2Title,
      miscDoc2Path: student.miscDoc2Path,
      miscDoc3Title: student.miscDoc3Title,
      miscDoc3Path: student.miscDoc3Path,
      miscDoc4Title: student.miscDoc4Title,
      miscDoc4Path: student.miscDoc4Path,
    };

    return { success: true, data };
  } catch (error: unknown) {
    console.error("Failed to fetch full student edit data:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to load student details for editing.",
    };
  }
}

