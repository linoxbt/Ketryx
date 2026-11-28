CREATE TABLE "assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" text NOT NULL,
	"witness_id" uuid NOT NULL,
	"rank" integer NOT NULL,
	"code" text NOT NULL,
	"state" text DEFAULT 'INVITED' NOT NULL,
	"invited_at" timestamp with time zone,
	"responded_at" timestamp with time zone,
	"assign_tx" text
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor" text NOT NULL,
	"action" text NOT NULL,
	"ref" text,
	"tx_hash" text,
	"data" jsonb
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"spec" jsonb NOT NULL,
	"spec_hash" text NOT NULL,
	"requester_id" uuid,
	"tier" text NOT NULL,
	"limit_key" text NOT NULL,
	"requester_agent_id" numeric,
	"requester_nullifier" numeric,
	"fee_usdt" bigint NOT NULL,
	"payer" text,
	"payment_tx" text,
	"paid_at" timestamp with time zone,
	"access_token_hash" text NOT NULL,
	"webhook_url" text,
	"max_witnesses" integer NOT NULL,
	"status" text DEFAULT 'CREATED' NOT NULL,
	"seed_commit" text NOT NULL,
	"server_seed_enc" text NOT NULL,
	"pool_hash" text,
	"commit_deadline" timestamp with time zone,
	"reveal_deadline" timestamp with time zone,
	"verdict" text,
	"report_hash" text,
	"opened_tx" text,
	"finalized_tx" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" text NOT NULL,
	"witness_id" uuid NOT NULL,
	"cngn" bigint NOT NULL,
	"tx_hash" text,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"role" text NOT NULL,
	"storage_key" text NOT NULL,
	"sha256" text NOT NULL,
	"phash" text,
	"captured_at" timestamp with time zone,
	"lat" real,
	"lng" real,
	"accuracy_m" real,
	"exif" jsonb
);
--> statement-breakpoint
CREATE TABLE "refunds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" text NOT NULL,
	"to_address" text NOT NULL,
	"usdt" bigint NOT NULL,
	"tx_hash" text,
	"record_tx" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "requesters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"wallet" text NOT NULL,
	"self_agent_id" numeric,
	"nullifier" numeric,
	"kind" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "requesters_wallet_unique" UNIQUE("wallet")
);
--> statement-breakpoint
CREATE TABLE "rfqs" (
	"id" text PRIMARY KEY NOT NULL,
	"job_ids" text[] NOT NULL,
	"claim_token_enc" text NOT NULL,
	"sell_amount" bigint,
	"buy_amount" bigint,
	"status" text NOT NULL,
	"tx_hash" text,
	"filled_at" timestamp with time zone,
	"raw" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assignment_id" uuid NOT NULL,
	"manifest" jsonb,
	"manifest_hash" text,
	"salt_enc" text,
	"commitment" text,
	"commit_tx" text,
	"reveal_tx" text,
	"valid" boolean,
	"invalid_reason" text,
	"scores" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "submissions_assignmentId_unique" UNIQUE("assignment_id")
);
--> statement-breakpoint
CREATE TABLE "verdicts" (
	"job_id" text PRIMARY KEY NOT NULL,
	"model" text NOT NULL,
	"input_digest" text NOT NULL,
	"output" jsonb NOT NULL,
	"agreement" real,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_inbox" (
	"event_id" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"body" jsonb NOT NULL,
	"processed" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "witnesses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tg_user_id" bigint NOT NULL,
	"payout_address" text NOT NULL,
	"self_agent_id" numeric,
	"agent_address" text,
	"agent_key_enc" text,
	"nullifier" numeric,
	"proof_expires_at" timestamp with time zone,
	"zones" text[] DEFAULT '{}'::text[] NOT NULL,
	"availability" jsonb,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"strikes" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "witnesses_tgUserId_unique" UNIQUE("tg_user_id"),
	CONSTRAINT "witnesses_selfAgentId_unique" UNIQUE("self_agent_id"),
	CONSTRAINT "witnesses_nullifier_unique" UNIQUE("nullifier")
);
--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_witness_id_witnesses_id_fk" FOREIGN KEY ("witness_id") REFERENCES "public"."witnesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_requester_id_requesters_id_fk" FOREIGN KEY ("requester_id") REFERENCES "public"."requesters"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_witness_id_witnesses_id_fk" FOREIGN KEY ("witness_id") REFERENCES "public"."witnesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_assignment_id_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."assignments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verdicts" ADD CONSTRAINT "verdicts_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "assignments_job_witness_uq" ON "assignments" USING btree ("job_id","witness_id");--> statement-breakpoint
CREATE INDEX "audit_log_ref_idx" ON "audit_log" USING btree ("ref");--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_payment_tx_uq" ON "jobs" USING btree ("payment_tx");--> statement-breakpoint
CREATE INDEX "jobs_status_idx" ON "jobs" USING btree ("status");--> statement-breakpoint
CREATE INDEX "jobs_limit_idx" ON "jobs" USING btree ("limit_key","created_at");--> statement-breakpoint
CREATE INDEX "witnesses_zones_gin" ON "witnesses" USING gin ("zones");--> statement-breakpoint
CREATE INDEX "witnesses_status_idx" ON "witnesses" USING btree ("status");