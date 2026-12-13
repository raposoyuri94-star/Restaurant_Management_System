CREATE TABLE restaurant_menus (
  restaurant_id INTEGER PRIMARY KEY REFERENCES restaurants(id) ON DELETE CASCADE,
  draft JSONB NOT NULL DEFAULT '{"categories":[]}'::jsonb,
  published JSONB,
  revision INTEGER NOT NULL DEFAULT 0,
  updated_at BIGINT NOT NULL,
  published_at BIGINT
);
