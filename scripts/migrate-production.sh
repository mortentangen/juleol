#!/usr/bin/env bash
set -euo pipefail

case "${VERCEL_ENV:-}" in
    production) ;;
    "")
        echo "VERCEL_ENV is missing. Enable Vercel system environment variables." >&2
        exit 1
        ;;
    *)
        echo "Skipping Supabase migrations outside production."
        exit 0
        ;;
esac

if [[ -z "${SUPABASE_DB_URL:-}" ]]; then
    echo "Set SUPABASE_DB_URL for the Production environment in Vercel." >&2
    exit 1
fi

exec npm exec --yes --package=supabase@2.79.0 -- supabase db push --db-url "$SUPABASE_DB_URL" --yes
