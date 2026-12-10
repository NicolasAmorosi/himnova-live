ALTER TABLE `program_items` ADD `song_background_asset_id` integer REFERENCES media_assets(id) ON DELETE SET NULL;
