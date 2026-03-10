import { Entity, PrimaryGeneratedColumn, ManyToOne, Column, CreateDateColumn, UpdateDateColumn, JoinColumn, Index } from 'typeorm';
import { Organization } from '@entities';
import { OrganizationInvoiceStatusEnum } from '@types';

@Entity('organization_invoices')
export class OrganizationInvoice {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organizationId' })
  organization: Organization;

  @Index()
  @Column({ type: 'integer' })
  organizationId: number;

  @Index()
  @Column({ type: 'varchar', length: 64, nullable: true, default: null })
  invoiceNumber: string | null;

  @Column({ type: 'timestamp' })
  periodStart: Date;

  @Column({ type: 'timestamp' })
  periodEnd: Date;

  @Column({ type: 'integer' })
  sessionsCount: number;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  perSessionFee: number;

  @Column({ type: 'varchar', length: 10, default: 'USD' })
  currency: string;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  totalAmount: number;

  @Column({ type: 'varchar', default: OrganizationInvoiceStatusEnum.DRAFT })
  status: OrganizationInvoiceStatusEnum;

  @CreateDateColumn()
  generatedAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @Column({ type: 'timestamp', nullable: true, default: null })
  dueDate: Date | null;

  @Column({ type: 'varchar', nullable: true, default: null })
  externalReference: string | null;
}
