-- +goose Up
CREATE TABLE users (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username text NOT NULL,
    username_normalized text NOT NULL UNIQUE,
    email text NOT NULL,
    email_normalized text NOT NULL UNIQUE,
    password_hash text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
    token_hash bytea PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);

CREATE TABLE places (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner_id bigint REFERENCES users (id) ON DELETE CASCADE,
    seed_key text UNIQUE CHECK (seed_key IS NULL OR owner_id IS NULL),
    name text NOT NULL CHECK (btrim(name) <> ''),
    description text,
    category text,
    url text,
    address text,
    latitude double precision,
    longitude double precision,
    price_rub integer CHECK (price_rub >= 0),
    min_minutes integer CHECK (min_minutes > 0),
    recommended_minutes integer CHECK (recommended_minutes > 0),
    source_url text,
    verified_on date,
    CHECK ((latitude IS NULL) = (longitude IS NULL)),
    CHECK (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180),
    CHECK (min_minutes <= recommended_minutes)
);

CREATE TABLE user_places (
    user_id bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    place_id bigint NOT NULL REFERENCES places (id) ON DELETE CASCADE,
    bookmark boolean NOT NULL DEFAULT false,
    favorite boolean NOT NULL DEFAULT false,
    note text,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, place_id)
);

CREATE TABLE visits (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id bigint NOT NULL,
    place_id bigint NOT NULL,
    rating smallint CHECK (rating BETWEEN 1 AND 5),
    note text,
    visited_at timestamptz NOT NULL DEFAULT now(),
    cleared_bookmark boolean NOT NULL DEFAULT false,
    UNIQUE (user_id, place_id),
    FOREIGN KEY (user_id, place_id) REFERENCES user_places (user_id, place_id) ON DELETE CASCADE
);

CREATE INDEX visits_place_ratings_idx ON visits (place_id) WHERE rating IS NOT NULL;

CREATE TABLE tags (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL UNIQUE
);

CREATE TABLE place_tags (
    place_id bigint NOT NULL REFERENCES places (id) ON DELETE CASCADE,
    tag_id bigint NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
    PRIMARY KEY (place_id, tag_id)
);

CREATE TABLE user_interests (
    user_id bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    tag_id bigint NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, tag_id)
);

CREATE TABLE recommendation_preferences (
    user_id bigint PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    parameters jsonb NOT NULL CHECK (jsonb_typeof(parameters) = 'object')
);

-- +goose Down
DROP TABLE recommendation_preferences, user_interests, place_tags, tags, visits,
    user_places, places, sessions, users;
