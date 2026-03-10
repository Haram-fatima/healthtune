import { MigrationInterface, QueryRunner } from "typeorm";

export class OrgBilling1771000000000 implements MigrationInterface {
    name = 'OrgBilling1771000000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            CREATE TABLE "organization_billing_configs" (
                "id" SERIAL NOT NULL,
                "organizationId" integer NOT NULL,
                "perSessionFee" numeric(10,2) NOT NULL,
                "currency" character varying(10) NOT NULL DEFAULT 'USD',
                "effectiveFrom" TIMESTAMP NOT NULL DEFAULT now(),
                "effectiveTo" TIMESTAMP NULL,
                "notes" text NULL,
                "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
                "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
                CONSTRAINT "PK_org_billing_configs_id" PRIMARY KEY ("id")
            )
        `);

        await queryRunner.query(`
            CREATE INDEX "IDX_org_billing_configs_orgId"
            ON "organization_billing_configs" ("organizationId")
        `);

        await queryRunner.query(`
            ALTER TABLE "organization_billing_configs"
            ADD CONSTRAINT "FK_org_billing_configs_org"
            FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
            ON DELETE CASCADE ON UPDATE NO ACTION
        `);

        await queryRunner.query(`
            CREATE TABLE "organization_invoices" (
                "id" SERIAL NOT NULL,
                "organizationId" integer NOT NULL,
                "periodStart" TIMESTAMP NOT NULL,
                "periodEnd" TIMESTAMP NOT NULL,
                "sessionsCount" integer NOT NULL,
                "perSessionFee" numeric(10,2) NOT NULL,
                "currency" character varying(10) NOT NULL DEFAULT 'USD',
                "totalAmount" numeric(10,2) NOT NULL,
                "status" character varying NOT NULL DEFAULT 'DRAFT',
                "generatedAt" TIMESTAMP NOT NULL DEFAULT now(),
                "dueDate" TIMESTAMP NULL,
                "externalReference" character varying NULL,
                CONSTRAINT "PK_org_invoices_id" PRIMARY KEY ("id")
            )
        `);

        await queryRunner.query(`
            CREATE INDEX "IDX_org_invoices_orgId"
            ON "organization_invoices" ("organizationId")
        `);

        await queryRunner.query(`
            ALTER TABLE "organization_invoices"
            ADD CONSTRAINT "FK_org_invoices_org"
            FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
            ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "organization_invoices" DROP CONSTRAINT "FK_org_invoices_org"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_org_invoices_orgId"`);
        await queryRunner.query(`DROP TABLE "organization_invoices"`);

        await queryRunner.query(`ALTER TABLE "organization_billing_configs" DROP CONSTRAINT "FK_org_billing_configs_org"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_org_billing_configs_orgId"`);
        await queryRunner.query(`DROP TABLE "organization_billing_configs"`);
    }
}

