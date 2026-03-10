import { MigrationInterface, QueryRunner } from 'typeorm';

export class AppointmentJoinUrl1770500000000 implements MigrationInterface {
  name = 'AppointmentJoinUrl1770500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "appointment" ADD "joinUrl" text`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "appointment" DROP COLUMN "joinUrl"`);
  }
}
