import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DoctorProfileService } from './doctor-profile.service';
import { DoctorProfile, User } from '@entities';

describe('DoctorProfileService', () => {
  let service: DoctorProfileService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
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

    service = module.get<DoctorProfileService>(DoctorProfileService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});