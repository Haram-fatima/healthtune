// src/doctor-profile/doctor-profile.controller.ts
import { Controller, Get, Post, Put, Delete, Body, HttpCode, HttpStatus, Param, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { DoctorProfileService } from './doctor-profile.service';
import { SwaggerApiResponse } from '@decorators';
import { ValidateId } from '@pipes/validate-id.pipe';
import { CreateDoctorProfileDto, UpdateDoctorProfileDto } from './dto';

@ApiTags('Doctor Profile')
@Controller('doctor-profile')
export class DoctorProfileController {
  constructor(private readonly doctorProfileService: DoctorProfileService) {}

  @Post('/')
  @HttpCode(HttpStatus.CREATED)
  @SwaggerApiResponse('Create doctor profile')
  async createDoctorProfile(@Body() reqBody: CreateDoctorProfileDto, @Req() req: Request) {
    const requesterId = +req.user.id;
    return this.doctorProfileService.createDoctorProfile(reqBody, requesterId);
  }

  @Get('/:id')
  @HttpCode(HttpStatus.OK)
  @SwaggerApiResponse('Get doctor profile by user id')
  async getDoctorProfile(@Param('id', ValidateId) id: number, @Req() req: Request) {
    const requesterId = +req.user.id;
    return this.doctorProfileService.getDoctorProfile(id, requesterId);
  }

  @Put('/:id')
  @HttpCode(HttpStatus.OK)
  @SwaggerApiResponse('Update doctor profile')
  async updateDoctorProfile(
    @Param('id', ValidateId) id: number,
    @Body() reqBody: UpdateDoctorProfileDto,
    @Req() req: Request,
  ) {
    const requesterId = +req.user.id;
    return this.doctorProfileService.updateDoctorProfile(id, reqBody, requesterId);
  }

  @Delete('/:id')
  @HttpCode(HttpStatus.OK)
  @SwaggerApiResponse('Delete doctor profile')
  async deleteDoctorProfile(@Param('id', ValidateId) id: number, @Req() req: Request) {
    const requesterId = +req.user.id;
    return this.doctorProfileService.deleteDoctorProfile(id, requesterId);
  }
}