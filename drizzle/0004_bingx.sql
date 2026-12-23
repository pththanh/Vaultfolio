CREATE TABLE "sync_state" (
	"account_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"stream" text NOT NULL,
	"cursor_time" timestamp with time zone NOT NULL,
	"data" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sync_state_account_id_provider_stream_pk" PRIMARY KEY("account_id","provider","stream")
);
--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "sync_state" ADD CONSTRAINT "sync_state_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_accountId_externalId_unique" UNIQUE("account_id","external_id");