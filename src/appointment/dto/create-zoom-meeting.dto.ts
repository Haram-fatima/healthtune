import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDate, IsInt, IsNotEmpty, IsOptional, IsPositive, IsString, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { Trim } from '@decorators';

export class CreateZoomMeetingDto {
  @ApiProperty({ example: '2026-02-12T10:00:00.000Z', description: 'Meeting start time (ISO 8601 format)' })
  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  startTime: Date;

  @ApiProperty({ example: 30, description: 'Meeting duration in minutes' })
  @IsNotEmpty()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  @Min(1)
  duration: number;

  @ApiPropertyOptional({ example: 'Patient Consultation - Healthtune', description: 'Meeting topic' })
  @IsOptional()
  @IsString()
  @Trim()
  topic?: string;

  @ApiPropertyOptional({ example: 'UTC', description: 'Meeting timezone' })
  @IsOptional()
  @IsString()
  @Trim()
  timezone?: string;
}
