CREATE TYPE "public"."journal_mood" AS ENUM('happy', 'normal', 'sad');--> statement-breakpoint
CREATE TABLE "journal_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"entry_date" date NOT NULL,
	"mood" "journal_mood",
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "journal_entries_userId_entryDate_unique" UNIQUE("user_id","entry_date"),
	CONSTRAINT "journal_entries_not_empty" CHECK (num_nonnulls("journal_entries"."mood", "journal_entries"."note") > 0)
);
--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;