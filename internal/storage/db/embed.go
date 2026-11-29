package db

import "embed"

//go:embed migrations/*.sql seed/*.json
var Files embed.FS
