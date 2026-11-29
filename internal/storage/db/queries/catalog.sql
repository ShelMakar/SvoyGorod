-- name: ListPublicPlaces :many
SELECT id, name,
       coalesce(category, '')::text AS category,
       coalesce(address, '')::text AS address,
       price_rub,
       coalesce(source_url, '')::text AS source_url,
       coalesce(to_char(verified_on, 'YYYY-MM-DD'), '')::text AS verified_on
FROM places
WHERE owner_id IS NULL
ORDER BY name COLLATE "C", id;

-- name: UpsertSeedPlace :exec
INSERT INTO places (seed_key, name, category, address, source_url, verified_on, latitude, longitude, photo, quality_rating)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
ON CONFLICT (seed_key) DO UPDATE
SET name = EXCLUDED.name,
    category = EXCLUDED.category,
    address = EXCLUDED.address,
    source_url = EXCLUDED.source_url,
    verified_on = EXCLUDED.verified_on,
    latitude = EXCLUDED.latitude,
    longitude = EXCLUDED.longitude,
    photo = EXCLUDED.photo,
    quality_rating = EXCLUDED.quality_rating
WHERE (places.name, places.category, places.address, places.source_url, places.verified_on,
       places.latitude, places.longitude, places.photo, places.quality_rating)
    IS DISTINCT FROM
    (EXCLUDED.name, EXCLUDED.category, EXCLUDED.address, EXCLUDED.source_url, EXCLUDED.verified_on,
     EXCLUDED.latitude, EXCLUDED.longitude, EXCLUDED.photo, EXCLUDED.quality_rating);
