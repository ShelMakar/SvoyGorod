-- +goose Up
CREATE TABLE place_creation_requests (
    user_id bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    request_key text NOT NULL,
    payload_hash bytea NOT NULL,
    place_id bigint NOT NULL REFERENCES places (id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, request_key)
);

-- +goose Down
DROP TABLE place_creation_requests;
