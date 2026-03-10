import { Column, Entity, JoinColumn, OneToOne, Unique } from 'typeorm';
import { BaseEntity, User } from '@entities';

@Entity({ name: 'doctor_profiles' })
@Unique(['userId'])
export class DoctorProfile extends BaseEntity {
  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ type: 'integer' })
  userId: number;

  // Basic info (email comes from User)
  @Column({ type: 'varchar', nullable: true })
  phoneNumber?: string;

  // Professional info: specializations, qualifications, yearsOfExperience, about, treatmentsOffered
  @Column({ type: 'jsonb', nullable: true })
  professionalInfo?: Record<string, any>;

  // Registration info: license number, authority, expiry, country, region
  @Column({ type: 'jsonb', nullable: true })
  registrationInfo?: Record<string, any>;

  // Availability config for future scheduling
  @Column({ type: 'jsonb', nullable: true })
  availability?: Record<string, any>;

  // Status flags: active/inactive, verificationStatus
  @Column({ type: 'jsonb', nullable: true })
  status?: Record<string, any>;
}