CREATE TABLE "wall_watches" (
	"user_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"wall_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wall_watches_user_id_location_id_wall_key_pk" PRIMARY KEY("user_id","location_id","wall_key")
);
--> statement-breakpoint
ALTER TABLE "wall_watches" ADD CONSTRAINT "wall_watches_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wall_watches" ADD CONSTRAINT "wall_watches_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "wall_watches_location_id_idx" ON "wall_watches" USING btree ("location_id");