-- +goose Up
CREATE TABLE plans (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    budget_rub integer NOT NULL CHECK (budget_rub >= 0),
    available_minutes integer NOT NULL CHECK (available_minutes BETWEEN 1 AND 720),
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, id)
);
CREATE INDEX plans_owner_recent ON plans (user_id, updated_at DESC, id DESC);

CREATE TABLE plan_stops (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    plan_id bigint NOT NULL REFERENCES plans (id) ON DELETE CASCADE,
    position smallint NOT NULL CHECK (position BETWEEN 1 AND 3),
    place_id bigint REFERENCES places (id) ON DELETE SET NULL,
    fallback_name text NOT NULL CHECK (btrim(fallback_name) <> ''),
    UNIQUE (plan_id, position) DEFERRABLE INITIALLY DEFERRED,
    UNIQUE (plan_id, place_id)
);
CREATE INDEX plan_stops_place ON plan_stops (place_id);

CREATE TABLE plan_creation_requests (
    user_id bigint NOT NULL,
    request_key text NOT NULL CHECK (length(request_key) BETWEEN 1 AND 128),
    payload_hash bytea NOT NULL,
    plan_id bigint NOT NULL,
    PRIMARY KEY (user_id, request_key),
    FOREIGN KEY (user_id, plan_id) REFERENCES plans (user_id, id) ON DELETE CASCADE
);

-- +goose Down
DROP TABLE plan_creation_requests;
DROP TABLE plan_stops;
DROP TABLE plans;
