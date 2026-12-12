ALTER TABLE tables ADD CONSTRAINT tables_flags CHECK(archived IN (0,1) AND online IN (0,1));
ALTER TABLE reservations ADD CONSTRAINT reservations_guests CHECK(guests BETWEEN 1 AND 30);
ALTER TABLE reservations ADD CONSTRAINT reservations_duration CHECK(duration BETWEEN 30 AND 300);
ALTER TABLE reservations ADD CONSTRAINT reservations_status CHECK(status IN ('confirmed','seated','completed','cancelled','no_show'));
ALTER TABLE reservations ADD CONSTRAINT reservations_time CHECK(time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
ALTER TABLE reservations ADD CONSTRAINT reservations_date CHECK(date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$');
ALTER TABLE table_blocks ADD CONSTRAINT blocks_range CHECK(start_min >= 0 AND end_min <= 1440);
CREATE UNIQUE INDEX reservations_tenant_id ON reservations(restaurant_id,id);
ALTER TABLE notifications ADD CONSTRAINT notifications_reservation_tenant FOREIGN KEY(restaurant_id,reservation_id) REFERENCES reservations(restaurant_id,id);
