-- +goose Up
CREATE TABLE visit_creation_requests (
    user_id bigint NOT NULL,
    place_id bigint NOT NULL,
    request_key text NOT NULL,
    payload_hash bytea NOT NULL,
    visit_id bigint NOT NULL,
    PRIMARY KEY (user_id, request_key),
    FOREIGN KEY (user_id, place_id) REFERENCES user_places (user_id, place_id) ON DELETE CASCADE
);

CREATE TABLE deleted_visits (
    visit_id bigint PRIMARY KEY,
    user_id bigint NOT NULL,
    place_id bigint NOT NULL,
    FOREIGN KEY (user_id, place_id) REFERENCES user_places (user_id, place_id) ON DELETE CASCADE
);

-- +goose Down
DROP TABLE deleted_visits, visit_creation_requests;
