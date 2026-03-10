import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNumber,
  IsOptional,
  IsString,
  IsArray,
  IsBoolean,
  IsInt,
  Min,
  Max,
  ValidateNested,
  IsIn,
} from 'class-validator';
import { Type } from 'class-transformer';
import { Trim } from '@decorators';

const verificationStatusEnum = ['unverified', 'pending', 'verified', 'rejected'] as const;
type VerificationStatus = (typeof verificationStatusEnum)[number];

export class ProfessionalInfoDto {
  @ApiPropertyOptional({ type: [String], example: ['Cardiology', 'Internal Medicine'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  specializations?: string[];

  @ApiPropertyOptional({ type: [String], example: ['MD', 'PhD'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  qualifications?: string[];

  @ApiPropertyOptional({ example: 10 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(80)
  yearsOfExperience?: number;

  @ApiPropertyOptional({ example: 'Experienced cardiologist' })
  @IsOptional()
  @IsString()
  @Trim()
  about?: string;

  @ApiPropertyOptional({ type: [String], example: ['ECG', 'Echocardiography'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  treatmentsOffered?: string[];
}

export class RegistrationInfoDto {
  @ApiPropertyOptional({ example: 'LIC123456' })
  @IsOptional()
  @IsString()
  @Trim()
  medicalLicenseNumber?: string;

  @ApiPropertyOptional({ example: 'PMC' })
  @IsOptional()
  @IsString()
  @Trim()
  issuingAuthority?: string;

  @ApiPropertyOptional({ example: '2025-12-31', nullable: true })
  @IsOptional()
  @IsString()
  @Trim()
  expiry?: string | null;

  @ApiPropertyOptional({ example: 'Pakistan' })
  @IsOptional()
  @IsString()
  @Trim()
  country?: string;

  @ApiPropertyOptional({ example: 'Punjab' })
  @IsOptional()
  @IsString()
  @Trim()
  stateOrRegion?: string;
}

export class AvailabilitySlotDto {
  @ApiPropertyOptional({ example: 'monday' })
  @IsOptional()
  @IsString()
  dayOfWeek?: string;

  @ApiPropertyOptional({ example: '09:00' })
  @IsOptional()
  @IsString()
  startTime?: string;

  @ApiPropertyOptional({ example: '17:00' })
  @IsOptional()
  @IsString()
  endTime?: string;

  @ApiPropertyOptional({ example: 'telemedicine' })
  @IsOptional()
  @IsString()
  locationType?: string;
}

export class AvailabilityDto {
  @ApiPropertyOptional({ example: 'Karachi' })
  @IsOptional()
  @IsString()
  timezone?: string;

  @ApiPropertyOptional({ example: 30 })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(240)
  defaultSlotDurationMinutes?: number;

  @ApiPropertyOptional({ type: () => [AvailabilitySlotDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AvailabilitySlotDto)
  slots?: AvailabilitySlotDto[];

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  acceptsWalkIns?: boolean;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  telemedicineAvailable?: boolean;

  @ApiPropertyOptional({ example: 20 })
  @IsOptional()
  @IsInt()
  @Min(1)
  maxAppointmentsPerDay?: number;
}

export class StatusDto {
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional({ enum: verificationStatusEnum })
  @IsOptional()
  @IsIn(verificationStatusEnum)
  verificationStatus?: VerificationStatus;
}

export class CreateDoctorProfileDto {
  @ApiProperty({ description: 'User ID of the doctor', example: 2 })
  @IsNumber()
  userId: number;

  @ApiPropertyOptional({ example: '+1234567890' })
  @IsOptional()
  @IsString()
  @Trim()
  phoneNumber?: string;

  @ApiPropertyOptional({ type: () => ProfessionalInfoDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ProfessionalInfoDto)
  professionalInfo?: ProfessionalInfoDto;

  @ApiPropertyOptional({ type: () => RegistrationInfoDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => RegistrationInfoDto)
  registrationInfo?: RegistrationInfoDto;

  @ApiPropertyOptional({ type: () => AvailabilityDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => AvailabilityDto)
  availability?: AvailabilityDto;

  @ApiPropertyOptional({ type: () => StatusDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => StatusDto)
  status?: StatusDto;
}
