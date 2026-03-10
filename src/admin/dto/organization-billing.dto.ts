import { IsDateString, IsEnum, IsInt, IsNotEmpty, IsNumber, IsOptional, IsPositive, IsString, MaxLength, Min } from 'class-validator';
import { OrganizationInvoiceStatusEnum } from '@types';
import { Type } from 'class-transformer';

export class UpdateOrganizationBillingConfigDto {
  @IsNumber()
  @IsPositive()
  perSessionFee: number;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  currency?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class GenerateOrganizationInvoiceDto {
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;
}

export class OrganizationInvoiceFilterDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number;

  @IsOptional()
  @IsEnum(OrganizationInvoiceStatusEnum)
  status?: OrganizationInvoiceStatusEnum;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  organizationId?: number;

  @IsOptional()
  @IsString()
  query?: string;

  @IsOptional()
  @IsString()
  @MaxLength(7)
  month?: string;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;
}

export class MonthlyBillingSummaryDto {
  @IsOptional()
  @IsString()
  @MaxLength(7)
  month?: string;
}

export class OrganizationSessionUsageQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(7)
  month?: string;
}

export class UpdateOrganizationInvoiceDto {
  @IsOptional()
  @IsEnum(OrganizationInvoiceStatusEnum)
  status?: OrganizationInvoiceStatusEnum;
}

