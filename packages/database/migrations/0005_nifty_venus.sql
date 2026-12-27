CREATE TABLE "checkpoints" (
	"board_id" uuid NOT NULL,
	"generation" integer NOT NULL,
	"sequence" integer NOT NULL,
	"payload" "bytea" NOT NULL,
	"checksum" text NOT NULL,
	CONSTRAINT "checkpoints_board_id_generation_sequence_pk" PRIMARY KEY("board_id","generation","sequence")
);
--> statement-breakpoint
CREATE TABLE "receipts" (
	"board_id" uuid NOT NULL,
	"generation" integer NOT NULL,
	"operation_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"origin" text NOT NULL,
	"request_key" text,
	CONSTRAINT "receipts_board_id_operation_id_pk" PRIMARY KEY("board_id","operation_id")
);
--> statement-breakpoint
CREATE TABLE "versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"board_id" uuid NOT NULL,
	"generation" integer NOT NULL,
	"sequence" integer NOT NULL,
	"payload" "bytea" NOT NULL,
	"checksum" text NOT NULL,
	"label" text NOT NULL,
	"actor_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "checkpoints" ADD CONSTRAINT "checkpoints_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "versions" ADD CONSTRAINT "versions_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "versions" ADD CONSTRAINT "versions_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "versions_by_board" ON "versions" USING btree ("board_id","created_at");
--> statement-breakpoint
INSERT INTO "receipts" ("board_id","generation","operation_id","actor_id","origin","request_key")
SELECT "board_id","generation","operation_id","actor_id","origin","request_key" FROM "board_updates";
