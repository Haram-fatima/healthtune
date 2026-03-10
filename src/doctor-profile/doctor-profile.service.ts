import { Injectable, NotFoundException, ForbiddenException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DoctorProfile, User } from '@entities';
import { CreateDoctorProfileDto, UpdateDoctorProfileDto } from './dto';
import { SuccessResponseMessages } from '@messages';

@Injectable()
export class DoctorProfileService {
  constructor(
    @InjectRepository(DoctorProfile)
    private readonly doctorProfileRepo: Repository<DoctorProfile>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
  ) {}

  async getDoctorProfile(doctorUserId: number, requesterUserId: number) {
    const requester = await this.userRepo.findOne({ where: { id: requesterUserId } });
    if (!requester) {
      throw new ForbiddenException('Invalid user');
    }

    const doctorUser = await this.userRepo.findOne({
      where: { id: doctorUserId, organizationId: requester.organizationId },
    });

    if (!doctorUser) {
      throw new NotFoundException('Doctor not found');
    }

    const profile = await this.doctorProfileRepo.findOne({ where: { userId: doctorUserId } });

    const fullName =
      [doctorUser.firstName, doctorUser.lastName].filter(Boolean).join(' ') ||
      doctorUser.username ||
      doctorUser.email;

    const base = {
      userId: doctorUser.id,
      clerkUserId: doctorUser.clerkUserId,
      fullName,
      email: doctorUser.email,
      phoneNumber: profile?.phoneNumber,
      professionalInfo: profile?.professionalInfo ?? {
        specializations: ['General Practitioner'],
        qualifications: [],
        yearsOfExperience: undefined,
        about: '',
        treatmentsOffered: [],
      },
      registrationInfo: profile?.registrationInfo ?? {
        medicalLicenseNumber: 'Not provided',
        issuingAuthority: undefined,
        expiry: null,
        country: undefined,
        stateOrRegion: undefined,
      },
      availability: profile?.availability ?? undefined,
      status: profile?.status ?? {
        active: !doctorUser.banned,
        verificationStatus: 'unverified',
      },
      metadata: {
        createdAt: doctorUser.createdAt?.toISOString?.(),
        updatedAt: doctorUser.updatedAt?.toISOString?.(),
      },
    };

    return { message: 'Doctor profile fetched successfully', data: base };
  }

  async createDoctorProfile(reqBody: CreateDoctorProfileDto, requesterUserId: number) {
    const requester = await this.userRepo.findOne({ where: { id: requesterUserId } });
    if (!requester) {
      throw new ForbiddenException('Invalid user');
    }

    const doctorUser = await this.userRepo.findOne({
      where: { id: reqBody.userId, organizationId: requester.organizationId },
    });
    if (!doctorUser) {
      throw new NotFoundException('Doctor not found');
    }

    const existing = await this.doctorProfileRepo.findOne({ where: { userId: reqBody.userId } });
    if (existing) {
      throw new ConflictException('Doctor profile already exists for this user');
    }

    const profile = this.doctorProfileRepo.create({
      userId: reqBody.userId,
      phoneNumber: reqBody.phoneNumber ?? undefined,
      professionalInfo: reqBody.professionalInfo ?? undefined,
      registrationInfo: reqBody.registrationInfo ?? undefined,
      availability: reqBody.availability ?? undefined,
      status: reqBody.status ?? undefined,
    });
    const saved = await this.doctorProfileRepo.save(profile);
    return { message: SuccessResponseMessages.created, data: saved };
  }

  async updateDoctorProfile(doctorUserId: number, reqBody: UpdateDoctorProfileDto, requesterUserId: number) {
    const requester = await this.userRepo.findOne({ where: { id: requesterUserId } });
    if (!requester) {
      throw new ForbiddenException('Invalid user');
    }

    const doctorUser = await this.userRepo.findOne({
      where: { id: doctorUserId, organizationId: requester.organizationId },
    });
    if (!doctorUser) {
      throw new NotFoundException('Doctor not found');
    }

    let profile = await this.doctorProfileRepo.findOne({ where: { userId: doctorUserId } });
    if (!profile) {
      profile = this.doctorProfileRepo.create({ userId: doctorUserId });
    }

    if (reqBody.phoneNumber !== undefined) profile.phoneNumber = reqBody.phoneNumber;
    if (reqBody.professionalInfo !== undefined) profile.professionalInfo = reqBody.professionalInfo as any;
    if (reqBody.registrationInfo !== undefined) profile.registrationInfo = reqBody.registrationInfo as any;
    if (reqBody.availability !== undefined) profile.availability = reqBody.availability as any;
    if (reqBody.status !== undefined) profile.status = reqBody.status as any;

    const saved = await this.doctorProfileRepo.save(profile);
    return { message: SuccessResponseMessages.updated, data: saved };
  }

  async deleteDoctorProfile(doctorUserId: number, requesterUserId: number) {
    const requester = await this.userRepo.findOne({ where: { id: requesterUserId } });
    if (!requester) {
      throw new ForbiddenException('Invalid user');
    }

    const doctorUser = await this.userRepo.findOne({
      where: { id: doctorUserId, organizationId: requester.organizationId },
    });
    if (!doctorUser) {
      throw new NotFoundException('Doctor not found');
    }

    const profile = await this.doctorProfileRepo.findOne({ where: { userId: doctorUserId } });
    if (profile) {
      await this.doctorProfileRepo.delete({ id: profile.id });
    }
    return { message: SuccessResponseMessages.deleted };
  }
}