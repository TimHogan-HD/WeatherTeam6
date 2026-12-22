CREATE INDEX "feedback_location_id_idx" ON "feedback" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "locations_user_id_idx" ON "locations" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "trip_locations_location_id_idx" ON "trip_locations" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "trip_rain_records_location_id_idx" ON "trip_rain_records" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "trips_user_id_idx" ON "trips" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "walls_location_id_idx" ON "walls" USING btree ("location_id");--> statement-breakpoint
ALTER TABLE "trip_locations" ADD CONSTRAINT "trip_locations_trip_location" UNIQUE("trip_id","location_id");