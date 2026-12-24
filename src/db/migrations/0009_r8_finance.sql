CREATE TABLE "contract_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"contract_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contract_files_file_id_unique" UNIQUE("file_id")
);
--> statement-breakpoint
CREATE TABLE "contracts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"number" varchar(60) NOT NULL,
	"amount" bigint NOT NULL,
	"signed_on" date,
	"created_by" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contracts_project_id_unique" UNIQUE("project_id"),
	CONSTRAINT "contracts_number_unique" UNIQUE("number"),
	CONSTRAINT "contracts_amount_positive" CHECK ("contracts"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "final_releases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"reason" varchar(500) NOT NULL,
	"until" date,
	"released_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid,
	CONSTRAINT "final_releases_revoked_complete" CHECK (("final_releases"."revoked_at" is null) = ("final_releases"."revoked_by" is null))
);
--> statement-breakpoint
CREATE TABLE "invoice_profiles" (
	"customer_id" uuid PRIMARY KEY NOT NULL,
	"title" varchar(100) NOT NULL,
	"tax_number" varchar(30) NOT NULL,
	"email" varchar(254),
	"phone" varchar(30),
	"address" varchar(200),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"title" varchar(100) NOT NULL,
	"tax_number" varchar(30) NOT NULL,
	"amount" bigint NOT NULL,
	"number" varchar(60),
	"issued_on" date,
	"file_id" uuid,
	"void_reason" varchar(500),
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoices_file_id_unique" UNIQUE("file_id"),
	CONSTRAINT "invoices_status_valid" CHECK ("invoices"."status" in ('pending', 'issued', 'voided')),
	CONSTRAINT "invoices_amount_positive" CHECK ("invoices"."amount" > 0),
	CONSTRAINT "invoices_issued_complete" CHECK ("invoices"."status" <> 'issued' or ("invoices"."number" is not null and "invoices"."issued_on" is not null and "invoices"."file_id" is not null)),
	CONSTRAINT "invoices_void_reason_present" CHECK (("invoices"."status" = 'voided') = ("invoices"."void_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "payment_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"contract_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"name" varchar(30) NOT NULL,
	"amount" bigint NOT NULL,
	"condition" varchar(200) DEFAULT '' NOT NULL,
	"due_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_plans_amount_positive" CHECK ("payment_plans"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "payment_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"amount" bigint NOT NULL,
	"received_on" date NOT NULL,
	"payer" varchar(100) NOT NULL,
	"reverses_id" uuid,
	"note" varchar(500) DEFAULT '' NOT NULL,
	"recorded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_records_reverses_id_unique" UNIQUE("reverses_id"),
	CONSTRAINT "payment_records_sign_valid" CHECK (("payment_records"."amount" > 0) = ("payment_records"."reverses_id" is null) and "payment_records"."amount" <> 0)
);
--> statement-breakpoint
CREATE TABLE "payment_vouchers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"record_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_vouchers_file_id_unique" UNIQUE("file_id")
);
--> statement-breakpoint
ALTER TABLE "inquiries" ADD COLUMN "anonymized_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "contract_files" ADD CONSTRAINT "contract_files_contract_id_contracts_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contracts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_files" ADD CONSTRAINT "contract_files_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "final_releases" ADD CONSTRAINT "final_releases_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "final_releases" ADD CONSTRAINT "final_releases_released_by_users_id_fk" FOREIGN KEY ("released_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "final_releases" ADD CONSTRAINT "final_releases_revoked_by_users_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_profiles" ADD CONSTRAINT "invoice_profiles_customer_id_users_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_plans" ADD CONSTRAINT "payment_plans_contract_id_contracts_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contracts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_records" ADD CONSTRAINT "payment_records_plan_id_payment_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."payment_plans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_records" ADD CONSTRAINT "payment_records_reverses_id_payment_records_id_fk" FOREIGN KEY ("reverses_id") REFERENCES "public"."payment_records"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_records" ADD CONSTRAINT "payment_records_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_vouchers" ADD CONSTRAINT "payment_vouchers_record_id_payment_records_id_fk" FOREIGN KEY ("record_id") REFERENCES "public"."payment_records"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_vouchers" ADD CONSTRAINT "payment_vouchers_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contract_files_contract_index" ON "contract_files" USING btree ("contract_id","created_at");--> statement-breakpoint
CREATE INDEX "contracts_created_by_index" ON "contracts" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "final_releases_project_index" ON "final_releases" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "final_releases_released_by_index" ON "final_releases" USING btree ("released_by");--> statement-breakpoint
CREATE INDEX "final_releases_revoked_by_index" ON "final_releases" USING btree ("revoked_by");--> statement-breakpoint
CREATE INDEX "invoices_project_index" ON "invoices" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "invoices_created_by_index" ON "invoices" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "payment_plans_contract_index" ON "payment_plans" USING btree ("contract_id","position");--> statement-breakpoint
CREATE INDEX "payment_plans_due_index" ON "payment_plans" USING btree ("due_on");--> statement-breakpoint
CREATE INDEX "payment_records_plan_index" ON "payment_records" USING btree ("plan_id","created_at");--> statement-breakpoint
CREATE INDEX "payment_records_received_index" ON "payment_records" USING btree ("received_on");--> statement-breakpoint
CREATE INDEX "payment_records_recorder_index" ON "payment_records" USING btree ("recorded_by");--> statement-breakpoint
CREATE INDEX "payment_vouchers_record_index" ON "payment_vouchers" USING btree ("record_id");