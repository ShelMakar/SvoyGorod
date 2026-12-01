package httpapi

import (
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/mail"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/ShelMakar/SvoyGorod/internal/storage"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"golang.org/x/crypto/bcrypt"
)

const sessionCookie = "svoy_session"
const sessionTTL = 7 * 24 * time.Hour

var usernamePattern = regexp.MustCompile(`^[a-zA-Zа-яА-ЯёЁ0-9_]{3,24}$`)

func errType(err error) string { return fmt.Sprintf("%T", err) }

type loginLimiter struct {
	mu       sync.Mutex
	window   time.Time
	attempts map[string]int
}

func (l *loginLimiter) allow(remote string) bool {
	ip, _, err := net.SplitHostPort(remote)
	if err != nil {
		ip = remote
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if now.Sub(l.window) >= time.Minute {
		l.window = now
		l.attempts = make(map[string]int)
	}
	if l.attempts[ip] >= 12 || (l.attempts[ip] == 0 && len(l.attempts) >= 4096) {
		return false
	}
	l.attempts[ip]++
	return true
}

func (a *api) permitAuth(w http.ResponseWriter, r *http.Request) bool {
	if !a.limiter.allow(r.RemoteAddr) {
		w.Header().Set("Retry-After", "60")
		problem(w, http.StatusTooManyRequests, "too_many_attempts", nil)
		return false
	}
	return true
}

func newToken() (string, []byte) {
	token := rand.Text()
	hash := sha256.Sum256([]byte(token))
	return token, hash[:]
}

func existingToken(r *http.Request) []byte {
	cookie, err := r.Cookie(sessionCookie)
	if err != nil || len(cookie.Value) == 0 || len(cookie.Value) > 128 {
		return nil
	}
	hash := sha256.Sum256([]byte(cookie.Value))
	return hash[:]
}

func setSession(w http.ResponseWriter, r *http.Request, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name: sessionCookie, Value: value, Path: "/", MaxAge: maxAge,
		HttpOnly: true, SameSite: http.SameSiteLaxMode, Secure: r.TLS != nil,
	})
}

func (a *api) register(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Username string `json:"username"`
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if !decode(w, r, &in) || !a.permitAuth(w, r) {
		return
	}
	in.Username = strings.TrimSpace(in.Username)
	in.Email = strings.TrimSpace(in.Email)
	fields := make(map[string]string)
	if !usernamePattern.MatchString(in.Username) {
		fields["username"] = "invalid_username"
	}
	addr, err := mail.ParseAddress(in.Email)
	if err != nil || addr.Address != in.Email || len(in.Email) > 254 {
		fields["email"] = "invalid_email"
	}
	if !validPassword(in.Password) {
		fields["password"] = "invalid_password"
	}
	if len(fields) > 0 {
		problem(w, http.StatusBadRequest, "validation_failed", fields)
		return
	}

	hash, err := bcrypt.GenerateFromPassword(passwordDigest(in.Password), bcrypt.DefaultCost)
	if err != nil {
		storeError(w, err)
		return
	}
	token, tokenHash := newToken()
	user, err := storage.Register(r.Context(), a.pool, in.Username, strings.ToLower(in.Username),
		in.Email, strings.ToLower(in.Email), passwordHashPrefix+string(hash), tokenHash, time.Now().Add(sessionTTL))
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		field := "username"
		if pgErr.ConstraintName == "users_email_normalized_key" {
			field = "email"
		}
		problem(w, http.StatusConflict, "account_conflict", map[string]string{field: "already_used"})
		return
	}
	if err != nil {
		storeError(w, err)
		return
	}
	setSession(w, r, token, int(sessionTTL.Seconds()))
	writeJSON(w, http.StatusCreated, user)
}

func (a *api) login(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Identifier string `json:"identifier"`
		Password   string `json:"password"`
	}
	if !decode(w, r, &in) || !a.permitAuth(w, r) {
		return
	}
	identifier := strings.ToLower(strings.TrimSpace(in.Identifier))
	if len(identifier) == 0 || len(identifier) > 254 || len(in.Password) > 4096 {
		problem(w, http.StatusUnauthorized, "invalid_credentials", nil)
		return
	}
	account, err := storage.FindCredentials(r.Context(), a.pool, identifier, strings.Contains(identifier, "@"))
	if errors.Is(err, pgx.ErrNoRows) {
		// Keep the work comparable for missing accounts.
		bcrypt.GenerateFromPassword(passwordDigest(in.Password), bcrypt.DefaultCost)
		problem(w, http.StatusUnauthorized, "invalid_credentials", nil)
		return
	}
	if err != nil {
		storeError(w, err)
		return
	}
	if !passwordMatches(account.PasswordHash, in.Password) {
		problem(w, http.StatusUnauthorized, "invalid_credentials", nil)
		return
	}
	token, hash := newToken()
	if err := storage.CreateSession(r.Context(), a.pool, account.ID, hash, time.Now().Add(sessionTTL)); err != nil {
		storeError(w, err)
		return
	}
	setSession(w, r, token, int(sessionTTL.Seconds()))
	writeJSON(w, http.StatusOK, account.User)
}

func (a *api) logout(w http.ResponseWriter, r *http.Request) {
	var body struct{}
	if !decode(w, r, &body) {
		return
	}
	if token := existingToken(r); token != nil {
		if err := storage.DeleteSession(r.Context(), a.pool, token); err != nil {
			storeError(w, err)
			return
		}
	}
	setSession(w, r, "", -1)
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusNoContent)
}

func (a *api) currentUser(w http.ResponseWriter, r *http.Request, required bool) (storage.User, bool) {
	if token := existingToken(r); token != nil {
		user, err := storage.FindSessionUser(r.Context(), a.pool, token)
		if err == nil {
			return user, true
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			storeError(w, err)
			return storage.User{}, false
		}
	}
	if required {
		problem(w, http.StatusUnauthorized, "sign_in_required", nil)
	}
	return storage.User{}, !required
}

func (a *api) me(w http.ResponseWriter, r *http.Request) {
	if user, ok := a.currentUser(w, r, true); ok {
		writeJSON(w, http.StatusOK, user)
	}
}
