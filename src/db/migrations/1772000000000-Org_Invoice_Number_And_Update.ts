import { MigrationInterface, QueryRunner } from "typeorm";

export class OrgInvoiceNumberAndUpdate1772000000000 implements MigrationInterface {
    name = 'OrgInvoiceNumberAndUpdate1772000000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            ALTER TABLE "organization_invoices"
            ADD COLUMN IF NOT EXISTS "invoiceNumber" character varying(64)
        `);

        await queryRunner.query(`
            ALTER TABLE "organization_invoices"
            ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP NOT NULL DEFAULT now()
        `);

        await queryRunner.query(`
            CREATE INDEX IF NOT EXISTS "IDX_org_invoices_invoice_number"
            ON "organization_invoices" ("invoiceNumber")
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX IF EXISTS "public"."IDX_org_invoices_invoice_number"`);
        await queryRunner.query(`ALTER TABLE "organization_invoices" DROP COLUMN IF EXISTS "updatedAt"`);
        await queryRunner.query(`ALTER TABLE "organization_invoices" DROP COLUMN IF EXISTS "invoiceNumber"`);
    }
}
