package storage

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type User struct {
	ID       int64  `json:"id"`
	Username string `json:"username"`
	Email    string `json:"email"`
}

type Credentials struct {
	User
	PasswordHash string
}

func Register(ctx context.Context, pool *pgxpool.Pool, username, normalized, email, emailNormalized, hash string, tokenHash []byte, expires time.Time) (User, error) {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return User{}, err
	}
	defer tx.Rollback(ctx)

	var user User
	err = tx.QueryRow(ctx, `
		INSERT INTO users (username, username_normalized, email, email_normalized, password_hash)
		VALUES ($1, $2, $3, $4, $5)
		RETURNING id, username, email`, username, normalized, email, emailNormalized, hash).
		Scan(&user.ID, &user.Username, &user.Email)
	if err != nil {
		return User{}, err
	}
	_, err = tx.Exec(ctx, "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)", tokenHash, user.ID, expires)
	if err != nil {
		return User{}, err
	}
	return user, tx.Commit(ctx)
}

func FindCredentials(ctx context.Context, pool *pgxpool.Pool, identifier string, isEmail bool) (Credentials, error) {
	query := "SELECT id, username, email, password_hash FROM users WHERE username_normalized = $1"
	if isEmail {
		query = "SELECT id, username, email, password_hash FROM users WHERE email_normalized = $1"
	}
	var account Credentials
	err := pool.QueryRow(ctx, query, identifier).Scan(&account.ID, &account.Username, &account.Email, &account.PasswordHash)
	return account, err
}

func CreateSession(ctx context.Context, pool *pgxpool.Pool, userID int64, tokenHash []byte, expires time.Time) error {
	_, err := pool.Exec(ctx, "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)", tokenHash, userID, expires)
	return err
}

func FindSessionUser(ctx context.Context, pool *pgxpool.Pool, tokenHash []byte) (User, error) {
	var user User
	err := pool.QueryRow(ctx, `
		SELECT u.id, u.username, u.email
		FROM sessions s JOIN users u ON u.id = s.user_id
		WHERE s.token_hash = $1 AND s.expires_at > now()`, tokenHash).
		Scan(&user.ID, &user.Username, &user.Email)
	return user, err
}

func DeleteSession(ctx context.Context, pool *pgxpool.Pool, tokenHash []byte) error {
	_, err := pool.Exec(ctx, "DELETE FROM sessions WHERE token_hash = $1", tokenHash)
	return err
}
