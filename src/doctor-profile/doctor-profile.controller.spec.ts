import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DoctorProfileController } from './doctor-profile.controller';
import { DoctorProfileService } from './doctor-profile.service';
import { DoctorProfile, User } from '@entities';

describe('DoctorProfileController', () => {
  let controller: DoctorProfileController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [DoctorProfileController],
      providers: [
        DoctorProfileService,
        {
          provide: getRepositoryToken(DoctorProfile),
          useValue: {},
        },
        {
          provide: getRepositoryToken(User),
          useValue: {},
        },
      ],
    }).compile();

    controller = module.get<DoctorProfileController>(DoctorProfileController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});