CREATE TABLE "entry_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"type" "cash_entry_type" NOT NULL,
	"amount" bigint,
	"wallet_id" uuid,
	"from_account_id" uuid,
	"to_wallet_id" uuid,
	"to_account_id" uuid,
	"category_id" uuid,
	"event_id" uuid,
	"fee" bigint,
	"note" text,
	"exclude_from_report" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entry_templates_userId_name_unique" UNIQUE("user_id","name"),
	CONSTRAINT "entry_templates_shape" CHECK (case "entry_templates"."type"
        when 'transfer' then "entry_templates"."category_id" is null
          and num_nonnulls("entry_templates"."wallet_id", "entry_templates"."from_account_id") = 1
          and num_nonnulls("entry_templates"."to_wallet_id", "entry_templates"."to_account_id") = 1
        when 'expense' then "entry_templates"."category_id" is not null and "entry_templates"."wallet_id" is not null
          and num_nonnulls("entry_templates"."from_account_id", "entry_templates"."to_wallet_id", "entry_templates"."to_account_id", "entry_templates"."fee") = 0
        when 'income' then "entry_templates"."category_id" is not null and "entry_templates"."wallet_id" is not null
          and num_nonnulls("entry_templates"."from_account_id", "entry_templates"."to_wallet_id", "entry_templates"."to_account_id", "entry_templates"."fee") = 0
        else false end),
	CONSTRAINT "entry_templates_amounts" CHECK (coalesce("entry_templates"."amount", 1) > 0 and coalesce("entry_templates"."fee", 1) > 0)
);
--> statement-breakpoint
ALTER TABLE "entry_templates" ADD CONSTRAINT "entry_templates_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entry_templates" ADD CONSTRAINT "entry_templates_wallet_id_wallets_id_fk" FOREIGN KEY ("wallet_id") REFERENCES "public"."wallets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entry_templates" ADD CONSTRAINT "entry_templates_from_account_id_accounts_id_fk" FOREIGN KEY ("from_account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entry_templates" ADD CONSTRAINT "entry_templates_to_wallet_id_wallets_id_fk" FOREIGN KEY ("to_wallet_id") REFERENCES "public"."wallets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entry_templates" ADD CONSTRAINT "entry_templates_to_account_id_accounts_id_fk" FOREIGN KEY ("to_account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entry_templates" ADD CONSTRAINT "entry_templates_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entry_templates" ADD CONSTRAINT "entry_templates_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE set null ON UPDATE no action;