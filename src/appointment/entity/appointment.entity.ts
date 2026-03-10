import { Patient, Session, User } from '@entities';
import { AppointmentStatus } from '@types';
import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, JoinColumn, ManyToOne, OneToOne } from 'typeorm';

@Entity({ name: 'appointment' })
export class Appointment {
  @PrimaryGeneratedColumn()
  id: number;

  // @ManyToOne(() => User, (user) => user.appointments, { eager: true })
  // doctor: User;

  @ManyToOne(() => Patient, (patient) => patient.appointments, { eager: false })
  @JoinColumn({ name: 'patientId' })
  patient: Patient;

  @Column({ type: 'integer' })
  patientId: number;

  @Column({ type: 'integer', nullable: true })
  doctorId: number;

  @Column({ type: 'timestamp', nullable: false })
  appointmentDate: Date;

  @Column({ type: 'varchar', length: 50, default: AppointmentStatus.Scheduled })
  status: AppointmentStatus;

  @Column({ type: 'text', nullable: true })
  reasonForVisit: string;

  @Column({ type: 'text', nullable: true })
  notes: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  appointmentType: string; // e.g., Consultation, Follow-up, Physical Exam

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  consultationFee: number;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  duration: number;

  @Column({ type: 'varchar', length: 100, nullable: true })
  location: string; // Clinic, Online, Home Visit

  @Column({ type: 'boolean', default: false })
  isTelemedicine: boolean; // Whether the appointment is virtual

  @Column({ type: 'varchar', length: 50, nullable: true })
  roomNumber: string; // If it's an in-person visit

  @Column({ type: 'varchar', length: 10, nullable: true })
  color: string;

  @Column({ type: 'text', nullable: true })
  joinUrl: string;

  @Column({ type: 'boolean', default: false })
  isCompleted: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @OneToOne(() => Session, (session) => session.appointment, { nullable: true })
  session: Session;
}
