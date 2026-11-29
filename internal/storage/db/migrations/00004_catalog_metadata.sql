-- +goose Up
ALTER TABLE places
    ADD COLUMN photo jsonb,
    ADD COLUMN quality_rating jsonb,
    DROP CONSTRAINT places_name_check,
    ADD CONSTRAINT places_name_or_url_check
        CHECK (btrim(name) <> '' OR (owner_id IS NOT NULL AND nullif(btrim(url), '') IS NOT NULL));

UPDATE places
SET name = ''
WHERE owner_id IS NOT NULL AND name = 'Место по ссылке' AND nullif(btrim(url), '') IS NOT NULL;

-- +goose Down
UPDATE places SET name = 'Место по ссылке' WHERE btrim(name) = '';
ALTER TABLE places
    DROP CONSTRAINT places_name_or_url_check,
    ADD CONSTRAINT places_name_check CHECK (btrim(name) <> ''),
    DROP COLUMN quality_rating,
    DROP COLUMN photo;
