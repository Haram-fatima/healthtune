import { Injectable, NotFoundException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, MoreThanOrEqual, Not, Repository } from 'typeorm';
import { ApiMessageData, ApiMessageDataPagination, AppointmentStatus, InsuranceTypeEnum, SettingNames, UserRolesEnum, PlanFeatureNameEnum, SessionStatusEnum } from '@types';
import { CreatePatientDto, GetPatientsDto, UpdatePatientDto } from 'src/dto';
import { ErrorResponseMessages, PatientErrorMessages, SuccessResponseMessages } from '@messages';
import { Appointment, FileStorage, Patient, Setting, User, UserPlanUsage, Session } from '@entities';
import { FileStorageService } from 'src/file-storage/file-storage.service';
import { RoleBasedAccessService } from 'src/common/services/role-based-access.service';
import { DataAccessService } from 'src/common/services/data-access.service';
import { EncryptionService } from 'src/common/encryption/encryption.service';
import moment from 'moment-timezone';

@Injectable()
export class PatientService {
  constructor(
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Setting)
    private readonly settingsRepository: Repository<Setting>,
    @InjectRepository(Appointment)
    private readonly appointmentRepository: Repository<Appointment>,
    @InjectRepository(FileStorage)
    private readonly fileStorageRepository: Repository<FileStorage>,
    @InjectRepository(UserPlanUsage)
    private readonly userPlanUsageRepository: Repository<UserPlanUsage>,
    @InjectRepository(Session)
    private readonly sessionRepository: Repository<Session>,
    private readonly fileStorageService: FileStorageService,
    private readonly roleBasedAccessService: RoleBasedAccessService,
    private readonly dataAccessService: DataAccessService,
    private readonly encryptionService: EncryptionService,
  ) {}

  async createPatient(reqBody: CreatePatientDto, userId: number): Promise<ApiMessageData> {
    // Get user and check permissions
    const user = await this.userRepository.findOne({
      where: { id: userId },
      relations: [
        'organization',
        'userPlan', 
        'userPlan.usage', 
        'userPlan.usage.planFeatureProperty', 
        'userPlan.usage.planFeatureProperty.feature',
        'organization.userPlan',
        'organization.userPlan.usage',
        'organization.userPlan.usage.planFeatureProperty',
        'organization.userPlan.usage.planFeatureProperty.feature'
      ],
    });
    if (!user) throw new NotFoundException('User not found');

    const { firstName, lastName, email, dateOfBirth, gender, maritalStatus, nationality, occupation, profileImage, address, medicalDetails, contactDetails, admissionDetails, insuranceDetails, languagePreference } = reqBody;
    //let mreCount = '0';
    let fetchedItem = await this.patientRepository.findOne({ where: {}, order: { id: 'DESC' } });
    let mreCount = fetchedItem?.id || 0; // Use the last patient's ID or 0 if no patients exist
    if (email) {
      const emailExists = await this.patientRepository.findOne({ where: { email, doctorId: userId } });
      if (emailExists) throw new NotFoundException(PatientErrorMessages.emailExists);
    }
    //if (patient) mreCount = patient.id.toString();
    const mreNumber = `MRE-${(+mreCount + 1).toString().padStart(7, '0')}`;
    let patient = this.patientRepository.create({
      mreNumber,
      firstName,
      lastName,
      email,
      dateOfBirth,
      gender,
      maritalStatus,
      nationality,
      occupation,
      doctorId: userId,
      organizationId: user.organizationId,
      languagePreference,
      address: address
        ? {
            streetAddress: address.streetAddress || null,
            city: address.city || null,
            area: address.area || null,
            postalCode: address.postalCode || null,
            country: address.country || null,
          }
        : null,
      medicalDetails: medicalDetails
        ? {
            bloodType: medicalDetails.bloodType || null,
            medicalHistory: medicalDetails.medicalHistory || null,
            allergies: medicalDetails.allergies || null,
            currentMedications: medicalDetails.currentMedications || null,
            chronicDiseases: medicalDetails.chronicDiseases || null,
            surgicalHistory: medicalDetails.surgicalHistory || null,
            isSmoker: medicalDetails.isSmoker !== undefined ? medicalDetails.isSmoker : null,
            isAlcoholic: medicalDetails.isAlcoholic !== undefined ? medicalDetails.isAlcoholic : null,
          }
        : null,
      contactDetails: contactDetails
        ? {
            phoneNumber: contactDetails.phoneNumber || null,
            emergencyContactName: contactDetails.emergencyContactName || null,
            emergencyContactRelationship: contactDetails.emergencyContactRelationship || null,
            emergencyContactPhone: contactDetails.emergencyContactPhone || null,
          }
        : null,
      admissionDetails: admissionDetails
        ? {
            admissionDate: admissionDetails.admissionDate || null,
            admissionReason: admissionDetails.admissionReason || null,
            roomNumber: admissionDetails.roomNumber || null,
            isDischarged: admissionDetails.isDischarged || null,
            dischargeDate: admissionDetails.dischargeDate !== undefined ? admissionDetails.dischargeDate : null,
          }
        : null,
      insuranceDetails: insuranceDetails
        ? {
            insuranceProvider: insuranceDetails.insuranceProvider || null,
            insurancePolicyNumber: insuranceDetails.insurancePolicyNumber || null,
            insuranceExpiryDate: insuranceDetails.insuranceExpiryDate || null,
            isInsured: insuranceDetails.isInsured !== undefined ? insuranceDetails.isInsured : true,
            effectiveDate: insuranceDetails.effectiveDate !== undefined ? insuranceDetails.effectiveDate : null,
            type: insuranceDetails.type || InsuranceTypeEnum.PRIVATE,
          }
        : null,
    });

    // HIPAA: Encrypt PHI fields before saving
    patient = this.encryptPhiFields(patient);

    if (profileImage && profileImage !== patient.profileImage) {
      const imageExists = this.fileStorageRepository.findOne({ where: { id: profileImage } });
      if (!imageExists) throw new NotFoundException(ErrorResponseMessages.fileNotExists);
      patient.profileImage = profileImage;
    }

    patient = await this.patientRepository.save(patient);

    if (patient.profileImage) {
      const image = await this.fileStorageRepository.findOne({ where: { id: patient.profileImage as number } });
      if (image) patient.profileImage = { id: image.id, fileName: image.name };
    }

    // HIPAA: Decrypt PHI fields for response
    patient = this.decryptPatientData(patient);

    return { message: SuccessResponseMessages.successGeneral, data: patient };
  }
  async updatePatient(patientId: number, reqBody: UpdatePatientDto, userId: number): Promise<ApiMessageData> {
    const { firstName, lastName, dateOfBirth, gender, maritalStatus, nationality, occupation, profileImage, address, contactDetails, medicalDetails, insuranceDetails, admissionDetails } = reqBody;

    let patient = await this.patientRepository.findOne({ where: { id: patientId } });
    if (!patient) throw new NotFoundException(PatientErrorMessages.patientNotExists);

    const user = await this.userRepository.findOne({
      where: { id: userId },
      relations: ['organization'],
    });
    if (!user) throw new NotFoundException('User not found');

    if (!(await this.dataAccessService.canAccessResource(user, patient.doctorId, user.clerkOrganizationId))) {
      throw new ForbiddenException('You do not have permission to update this patient');
    }

    // HIPAA: Decrypt patient data first before updating
    patient = this.decryptPatientData(patient);

    patient.firstName = firstName || patient.firstName;
    patient.lastName = lastName || patient.lastName;
    patient.dateOfBirth = dateOfBirth ?? patient.dateOfBirth;
    patient.gender = gender ?? patient.gender;
    patient.maritalStatus = maritalStatus ?? patient.maritalStatus;
    patient.nationality = nationality ?? patient.nationality;
    patient.occupation = occupation ?? patient.occupation;
    patient.address = address ? { ...patient.address, ...address } : patient.address;
    patient.contactDetails = contactDetails ? { ...patient.contactDetails, ...contactDetails } : patient.contactDetails;
    patient.medicalDetails = medicalDetails ? { ...patient.medicalDetails, ...medicalDetails } : patient.medicalDetails;
    patient.insuranceDetails = insuranceDetails ? { ...patient.insuranceDetails, ...insuranceDetails } : patient.insuranceDetails;
    patient.admissionDetails = admissionDetails ? { ...patient.admissionDetails, ...admissionDetails } : patient.admissionDetails;

    if (profileImage && profileImage !== patient.profileImage) {
      const imageExists = this.fileStorageRepository.findOne({ where: { id: profileImage as number } });
      if (!imageExists) throw new NotFoundException(ErrorResponseMessages.fileNotExists);
      if (patient.profileImage) {
        const previousImageExists = this.fileStorageRepository.findOne({ where: { id: patient.profileImage as number } });
        if (previousImageExists) await this.fileStorageService.deleteFileStorage(patient.profileImage as number);
      }
      patient.profileImage = profileImage;
    }

    // HIPAA: Encrypt PHI fields before saving
    patient = this.encryptPhiFields(patient);

    patient = await this.patientRepository.save(patient);

    if (patient.profileImage) {
      const image = await this.fileStorageRepository.findOne({ where: { id: patient.profileImage as number } });
      if (image) patient.profileImage = { id: image.id, fileName: image.name };
    }

    // HIPAA: Decrypt PHI fields for response
    patient = this.decryptPatientData(patient);

    return { message: SuccessResponseMessages.successGeneral, data: patient };
  }

async getPatientsByAppointment(getPatientDto: GetPatientsDto, userId: number, requestPermissions: string[] = []): Promise<ApiMessageDataPagination> {
    try {
      // Get user and organization context
      const user = await this.userRepository.findOne({
        where: { id: userId },
        relations: ['organization', 'role', 'role.permissions'],
      });
      if (!user) throw new NotFoundException('User not found');

      const { query, page = 1, limit = 10, gender, maritalStatus, nationality, sort = 'DESC', byTodayAppointment = false } = getPatientDto;

      let qb = this.patientRepository.createQueryBuilder('patient');

      if (gender) qb.andWhere('LOWER(patient.gender) = LOWER(:gender)', { gender });
      if (maritalStatus) qb.andWhere('LOWER(patient.maritalStatus) = LOWER(:maritalStatus)', { maritalStatus });
      if (nationality) qb.andWhere('LOWER(patient.nationality) = LOWER(:nationality)', { nationality });

      const effectivePermissions = requestPermissions.length > 0
        ? requestPermissions.map((key) => ({ key }))
        : (user.role?.permissions || []);

      const effectiveUser = {
        ...user,
        role: {
          ...user.role,
          permissions: effectivePermissions,
        },
      };

      // Apply organization-based filtering
      qb = await this.dataAccessService.applyPatientsOrganizationFilter(qb, effectiveUser, userId, 'patient');

      if (user.role && user.role.name === UserRolesEnum.DOCTOR) {
        try {
          const doctorSetting = await this.settingsRepository.findOne({
            where: { userId: userId, name: SettingNames.EnablePatientByAppointments },
          });

          if (doctorSetting?.value === true) {
            const todayStart = moment().startOf('day').toDate();
            const todayEnd = moment().endOf('day').toDate();

            qb.innerJoinAndSelect('patient.appointments', 'appointment')
              .andWhere('appointment.doctorId = :userId', { userId })
              .andWhere('appointment.appointmentDate BETWEEN :todayStart AND :todayEnd', {
                todayStart,
                todayEnd,
              });
          }
        } catch (settingError) {
          console.warn('Error fetching doctor appointment setting:', settingError.message);
          // Continue without the setting filter
        }
      }

      // Get all matching patients (will filter by query in memory)
      const allPatients = await qb.orderBy('patient.id', sort).getMany();

      // Decrypt all patients
      const decryptedPatients = allPatients.map(patient => this.decryptPatientData(patient));

      // Filter by query on decrypted data
      let filteredPatients = decryptedPatients;
      if (query) {
        const lowerQuery = query.toLowerCase();
        filteredPatients = decryptedPatients.filter(patient => 
          (patient.firstName && patient.firstName.toLowerCase().includes(lowerQuery)) ||
          (patient.lastName && patient.lastName.toLowerCase().includes(lowerQuery)) ||
          (patient.mreNumber && patient.mreNumber.toLowerCase().includes(lowerQuery)) ||
          (patient.email && patient.email.toLowerCase().includes(lowerQuery))
        );
      }

      // Apply pagination on filtered results
      const startIndex = (page - 1) * limit;
      const paginatedPatients = filteredPatients.slice(startIndex, startIndex + limit);
      const total = filteredPatients.length;
      const lastPage = Math.ceil(total / limit);

      // Load profile images and appointments for paginated results
      for (const patient of paginatedPatients) {
        if (patient.profileImage) {
          const image = await this.fileStorageRepository.findOne({ where: { id: patient.profileImage as number } });
          if (image) patient.profileImage = { id: image.id, fileName: image.name };
        }
        const appointments = await this.appointmentRepository.find({ where: { patientId: patient.id, appointmentDate: MoreThanOrEqual(moment().subtract(20, 'minutes').toDate()), status: Not(AppointmentStatus.Completed) }, relations: ['session'], order: { appointmentDate: 'ASC' } });
        patient.appointments = appointments;
      }

      return {
        message: SuccessResponseMessages.successGeneral,
        data: paginatedPatients,
        page,
        total,
        lastPage,
      };
    } catch (error) {
      console.error('Error in getPatientsByAppointment:', error.message);
      throw new BadRequestException('Error fetching patients by appointment: ' + error.message);
    }
  }

  async getPatients(getPatientDto: GetPatientsDto, userId: number, requestPermissions: string[] = []): Promise<ApiMessageDataPagination> {
    // Get user and organization context
    const user = await this.userRepository.findOne({
      where: { id: userId },
      relations: ['organization', 'role', 'role.permissions'],
    });
    if (!user) throw new NotFoundException('User not found');

    const { query, page = 1, limit = 10, gender, maritalStatus, nationality, sort = 'DESC', byTodayAppointment = false } = getPatientDto;

    let qb = this.patientRepository.createQueryBuilder('patient');

    // Only apply database filters for non-encrypted fields
    // Skip query filter here as encrypted fields can't be searched at DB level
    if (gender) qb.andWhere('LOWER(patient.gender) = LOWER(:gender)', { gender });
    if (maritalStatus) qb.andWhere('LOWER(patient.maritalStatus) = LOWER(:maritalStatus)', { maritalStatus });
    if (nationality) qb.andWhere('LOWER(patient.nationality) = LOWER(:nationality)', { nationality });

    const effectivePermissions = requestPermissions.length > 0
      ? requestPermissions.map((key) => ({ key }))
      : (user.role?.permissions || []);

    const effectiveUser = {
      ...user,
      role: {
        ...user.role,
        permissions: effectivePermissions,
      },
    };

    // Apply organization-based filtering
    qb = await this.dataAccessService.applyPatientsOrganizationFilter(qb, effectiveUser, userId, 'patient');

    // Get all matching patients (will filter by query in memory)
    const allPatients = await qb.orderBy('patient.id', sort).getMany();

    // Decrypt all patients
    const decryptedPatients = allPatients.map(patient => {
      if (patient.profileImage) {
        // Handle profile image separately
      }
      return this.decryptPatientData(patient);
    });

    // Filter by query on decrypted data
    let filteredPatients = decryptedPatients;
    if (query) {
      const lowerQuery = query.toLowerCase();
      filteredPatients = decryptedPatients.filter(patient => 
        (patient.firstName && patient.firstName.toLowerCase().includes(lowerQuery)) ||
        (patient.lastName && patient.lastName.toLowerCase().includes(lowerQuery)) ||
        (patient.mreNumber && patient.mreNumber.toLowerCase().includes(lowerQuery)) ||
        (patient.email && patient.email.toLowerCase().includes(lowerQuery))
      );
    }

    // Apply pagination on filtered results
    const startIndex = (page - 1) * limit;
    const paginatedPatients = filteredPatients.slice(startIndex, startIndex + limit);
    const total = filteredPatients.length;
    const lastPage = Math.ceil(total / limit);

    // Load profile images for paginated results
    for (const patient of paginatedPatients) {
      if (patient.profileImage) {
        const image = await this.fileStorageRepository.findOne({ where: { id: patient.profileImage as number } });
        if (image) patient.profileImage = { id: image.id, fileName: image.name };
      }
    }

    return {
      message: SuccessResponseMessages.successGeneral,
      data: paginatedPatients,
      page,
      total,
      lastPage,
    };
  }

  async getPatient(patientId: number, userId: number): Promise<ApiMessageData> {
    // Get user and organization context
    const user = await this.userRepository.findOne({
      where: { id: userId },
      relations: ['organization', 'role', 'role.permissions'],
    });
    if (!user) throw new NotFoundException('User not found');

    //const userContext = this.roleBasedAccessService.getUserOrganizationContext(user);

    const patient = await this.patientRepository.findOne({
      where: { id: patientId },
      relations: ['doctor'],
    });

    if (!patient) throw new NotFoundException(PatientErrorMessages.patientNotExists);

    // Check if user can access this patient
    if (!(await this.dataAccessService.canAccessResource(user, patient.doctorId, user.clerkOrganizationId))) {
      throw new ForbiddenException('You do not have permission to access this patient');
    }

    if (patient.profileImage) {
      const image = await this.fileStorageRepository.findOne({ where: { id: patient.profileImage as number } });
      if (image) patient.profileImage = { id: image.id, fileName: image.name };
    }

    // HIPAA: Decrypt PHI fields for response
    const decryptedPatient = this.decryptPatientData(patient);

    return { message: SuccessResponseMessages.successGeneral, data: decryptedPatient };
  }

  async deletePatient(patientId: number, userId: number): Promise<ApiMessageData> {
    // Get user and organization context
    const user = await this.userRepository.findOne({
      where: { id: userId },
      relations: ['organization'],
    });
    if (!user) throw new NotFoundException('User not found');

    //const userContext = await this.roleBasedAccessService.getUserOrganizationContext(user);

    const patient = await this.patientRepository.findOne({
      where: { id: patientId },
      relations: ['doctor'],
    });

    if (!patient) throw new NotFoundException(PatientErrorMessages.patientNotExists);

    // Check if user can access this patient
    if (!(await this.dataAccessService.canAccessResource(user, patient.doctorId, user.clerkOrganizationId))) {
      throw new ForbiddenException('You do not have permission to delete this patient');
    }

    if (patient.profileImage) {
      const previousImageExists = this.fileStorageRepository.findOne({ where: { id: patient.profileImage as number } });
      if (previousImageExists) await this.fileStorageService.deleteFileStorage(patient.profileImage as number);
    }
    await this.patientRepository.delete({ id: patientId });

    return { message: SuccessResponseMessages.successGeneral, data: patient };
  }

  private encryptPhiFields(patient: any): any {
    const topLevelPhiFields = ['mreNumber', 'firstName', 'lastName', 'email'];
    const nestedPhiFields = {
      contactDetails: ['phoneNumber', 'emergencyContactName', 'emergencyContactPhone'],
      medicalDetails: ['medicalHistory', 'allergies', 'currentMedications', 'chronicDiseases', 'surgicalHistory'],
      insuranceDetails: ['insuranceProvider', 'insurancePolicyNumber'],
      admissionDetails: ['admissionReason'],
    };

    const encrypted = { ...patient };

    // Encrypt top-level fields
    topLevelPhiFields.forEach((field) => {
      if (encrypted[field] && typeof encrypted[field] === 'string') {
        encrypted[field] = this.encryptionService.encrypt(encrypted[field]);
      }
    });

    // Encrypt nested fields
    Object.entries(nestedPhiFields).forEach(([objectKey, fields]) => {
      if (encrypted[objectKey] && typeof encrypted[objectKey] === 'object') {
        encrypted[objectKey] = { ...encrypted[objectKey] };
        (fields as string[]).forEach((field) => {
          if (encrypted[objectKey][field] && typeof encrypted[objectKey][field] === 'string') {
            encrypted[objectKey][field] = this.encryptionService.encrypt(encrypted[objectKey][field]);
          }
        });
      }
    });

    return encrypted;
  }


  private decryptPatientData(patient: any): any {
    const topLevelPhiFields = ['mreNumber', 'firstName', 'lastName', 'email'];
    const nestedPhiFields = {
      contactDetails: ['phoneNumber', 'emergencyContactName', 'emergencyContactPhone'],
      medicalDetails: ['medicalHistory', 'allergies', 'currentMedications', 'chronicDiseases', 'surgicalHistory'],
      insuranceDetails: ['insuranceProvider', 'insurancePolicyNumber'],
      admissionDetails: ['admissionReason'],
    };

    const decrypted = { ...patient };

    // Helper function to attempt decryption
    const tryDecrypt = (value: any): any => {
      if (!value || typeof value !== 'string') return value;
      
      // Check if it looks like an encrypted value (contains colons which indicate encryption format)
      if (!value.includes(':')) return value;
      
      try {
        const result = this.encryptionService.decrypt(value);
        return result;
      } catch (error) {
        console.warn(`Failed to decrypt value:`, error.message);
        // Return original value if decryption fails
        return value;
      }
    };

    // Decrypt top-level fields
    topLevelPhiFields.forEach((field) => {
      if (decrypted[field]) {
        decrypted[field] = tryDecrypt(decrypted[field]);
      }
    });

    // Decrypt nested fields
    Object.entries(nestedPhiFields).forEach(([objectKey, fields]) => {
      if (decrypted[objectKey] && typeof decrypted[objectKey] === 'object') {
        decrypted[objectKey] = { ...decrypted[objectKey] };
        (fields as string[]).forEach((field) => {
          if (decrypted[objectKey][field]) {
            decrypted[objectKey][field] = tryDecrypt(decrypted[objectKey][field]);
          }
        });
      }
    });

    return decrypted;
  }
}

