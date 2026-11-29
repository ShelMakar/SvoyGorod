package httpapi

import (
	"crypto/sha256"
	"encoding/hex"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
)

const passwordHashPrefix = "sha256:"

func validPassword(password string) bool {
	if len(password) > 4096 || utf8.RuneCountInString(password) < 8 {
		return false
	}

	var upper, lower, digit bool
	for _, r := range password {
		upper = upper || unicode.IsUpper(r)
		lower = lower || unicode.IsLower(r)
		digit = digit || unicode.IsDigit(r)
	}
	return upper && lower && digit
}

func passwordDigest(password string) []byte {
	sum := sha256.Sum256([]byte(password))
	return []byte(hex.EncodeToString(sum[:]))
}

func passwordMatches(stored, password string) bool {
	if hash, ok := strings.CutPrefix(stored, passwordHashPrefix); ok {
		return bcrypt.CompareHashAndPassword([]byte(hash), passwordDigest(password)) == nil
	}
	// Existing accounts use the original bcrypt hash.
	return len(password) <= 72 && bcrypt.CompareHashAndPassword([]byte(stored), []byte(password)) == nil
}
