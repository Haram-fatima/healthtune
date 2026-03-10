import { ApiProperty } from '@nestjs/swagger';

class ProfessionalInfoDto {
  @ApiProperty({ type: [String] })
  specializations: string[];

  @ApiProperty({ type: [String], required: false })
  qualifications?: string[];

  @ApiProperty({ required: false })
  yearsOfExperience?: number;

  @ApiProperty({ required: false })
  about?: string;

  @ApiProperty({ type: [String], required: false })
  treatmentsOffered?: string[];
}

class RegistrationInfoDto {
  @ApiProperty()
  medicalLicenseNumber: string;

  @ApiProperty({ required: false })
  issuingAuthority?: string;

  @ApiProperty({ required: false, nullable: true })
  expiry?: string | null;

  @ApiProperty({ required: false })
  country?: string;

  @ApiProperty({ required: false })
  stateOrRegion?: string;
}

class AvailabilityDto {
  @ApiProperty({ required: false })
  timezone?: string;

  @ApiProperty({ required: false })
  defaultSlotDurationMinutes?: number;

  @ApiProperty({ required: false, type: () => [Object] })
  slots?: any[];

  @ApiProperty({ required: false })
  acceptsWalkIns?: boolean;

  @ApiProperty({ required: false })
  telemedicineAvailable?: boolean;

  @ApiProperty({ required: false })
  maxAppointmentsPerDay?: number;
}

class StatusDto {
  @ApiProperty()
  active: boolean;

  @ApiProperty()
  verificationStatus: 'unverified' | 'pending' | 'verified' | 'rejected';
}

export class DoctorProfileResponseDto {
  @ApiProperty()
  userId: number;

  @ApiProperty()
  clerkUserId?: string;

  @ApiProperty()
  fullName: string;

  @ApiProperty()
  email: string;

  @ApiProperty({ required: false })
  phoneNumber?: string;

  @ApiProperty({ type: () => ProfessionalInfoDto, required: false })
  professionalInfo?: ProfessionalInfoDto;

  @ApiProperty({ type: () => RegistrationInfoDto, required: false })
  registrationInfo?: RegistrationInfoDto;

  @ApiProperty({ type: () => AvailabilityDto, required: false })
  availability?: AvailabilityDto;

  @ApiProperty({ type: () => StatusDto, required: false })
  status?: StatusDto;

  @ApiProperty({ required: false })
  metadata?: {
    createdAt?: string;
    updatedAt?: string;
  };
}