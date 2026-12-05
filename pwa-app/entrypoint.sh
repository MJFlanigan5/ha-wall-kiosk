#!/bin/sh
# Two ways to get Basic Auth credentials in place before nginx starts:
#
# 1. BASIC_AUTH_USER/BASIC_AUTH_PASS set (scripted/automated deploys) —
#    write .htpasswd directly, no setup screen needed.
# 2. Neither set (normal path) — leave .htpasswd absent; setup-server.py
#    serves /setup so the login gets created through the browser, same
#    model Home Assistant/Homey use for their own first-run setup —
#    whoever's first to the browser after a fresh deploy sets it, no
#    separate token to go find. The real gate is deliberately choosing
#    when to point a public tunnel at this container, not a secret
#    required to complete setup.
set -e

# /etc/nginx/auth is the mounted volume (see docker-compose.yml) — without
# it, .htpasswd only ever lived in the container's own writable layer,
# meaning every redeploy (docker compose up --build, down+up, even a
# plain `docker rm` + `run`) silently wiped the configured login and
# reopened the wide-open pre-setup state. Confirmed live: recreated the
# container after completing setup, and it reverted to showing the setup
# form again — a real, not theoretical, gap given redeploys happen every
# time this repo gets updated. mkdir here since a freshly created named
# volume mounts as an empty directory.
mkdir -p /etc/nginx/auth

# Only if .htpasswd doesn't already exist — without this check, leaving
# BASIC_AUTH_USER/PASS set in .env (e.g. leftover from earlier testing)
# would silently overwrite a real login someone already created through
# /setup on every subsequent restart. Same "can only happen once" rule
# /setup itself already follows; this path should be no different.
if [ -n "$BASIC_AUTH_USER" ] && [ -n "$BASIC_AUTH_PASS" ] && [ ! -f /etc/nginx/auth/.htpasswd ]; then
  HASH=$(openssl passwd -apr1 "$BASIC_AUTH_PASS")
  if [ -z "$HASH" ]; then
    echo "ERROR: password hash generation failed." >&2
    exit 1
  fi
  echo "$BASIC_AUTH_USER:$HASH" > /etc/nginx/auth/.htpasswd
  echo "Basic Auth configured from BASIC_AUTH_USER/BASIC_AUTH_PASS."
fi

# Which config nginx loads depends on whether a login already exists —
# .htpasswd may already be there from the block above, from a previous
# run (persisted volume), or from a completed /setup on an earlier boot.
# setup-server.py performs the same swap+reload itself the moment setup
# completes mid-session, so this stays correct either way.
if [ -f /etc/nginx/auth/.htpasswd ]; then
  cp /etc/nginx/templates/nginx-postsetup.conf /etc/nginx/conf.d/default.conf
else
  cp /etc/nginx/templates/nginx-presetup.conf /etc/nginx/conf.d/default.conf
fi

# Always started regardless of which config is active — setup-server.py
# already checks for .htpasswd itself and shows "already configured" when
# it exists, so this stays correct either way. Started conditionally
# before, hitting /setup on an env-var-configured deploy returned a bare
# 502 instead of that message, since nothing was listening on 8081 at all
# — found via actually curling it, not just reading the code back.
# Optional header-token listener for automation clients (see
# nginx-agent.conf). Absent unless FOYER_AGENT_TOKEN is set, and separate
# from default.conf so setup-server.py's config swap never touches it.
if [ -n "$FOYER_AGENT_TOKEN" ]; then
  case "$FOYER_AGENT_TOKEN" in
    *[!A-Za-z0-9_-]*) echo "ERROR: FOYER_AGENT_TOKEN must be URL-safe (A-Z a-z 0-9 _ -)." >&2; exit 1;;
  esac
  if [ "${#FOYER_AGENT_TOKEN}" -lt 32 ]; then
    echo "ERROR: FOYER_AGENT_TOKEN must be at least 32 characters." >&2; exit 1
  fi
  sed "s|__TOKEN__|$FOYER_AGENT_TOKEN|" /etc/nginx/templates/nginx-agent.conf > /etc/nginx/conf.d/agent.conf
  echo "Agent listener enabled on :8082."
else
  rm -f /etc/nginx/conf.d/agent.conf
fi

# Split-flap board proxy (Living Room tile). nginx adds the board's API key
# so it never reaches the browser; only the routes the tile uses pass.
if [ -n "$SPLITFLAP_URL" ] && [ -n "$SPLITFLAP_API_KEY" ]; then
  case "$SPLITFLAP_URL$SPLITFLAP_API_KEY" in
    *[!A-Za-z0-9_:/.-]*) echo "ERROR: SPLITFLAP_URL/SPLITFLAP_API_KEY contain unexpected characters." >&2; exit 1;;
  esac
  cat > /etc/nginx/splitflap.conf <<EOF
location ~ ^/splitflap/(stream|state|boards|boards/[0-9]+/show|message|snooze|tv)\$ {
    rewrite ^/splitflap/(.*)\$ /api/\$1 break;
    proxy_pass $SPLITFLAP_URL;
    proxy_set_header X-API-Key "$SPLITFLAP_API_KEY";
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_buffering off;
    proxy_read_timeout 1h;
    add_header Cache-Control "no-store";
}
EOF
  echo "Split-flap proxy enabled."
else
  rm -f /etc/nginx/splitflap.conf
fi

# Healthchecks (LXC 109) proxy for the Health page's Scheduled jobs tile.
# Read-only API key, added here so it never reaches the browser; GET only.
if [ -n "$HEALTHCHECKS_URL" ] && [ -n "$HEALTHCHECKS_READONLY_KEY" ]; then
  case "$HEALTHCHECKS_URL$HEALTHCHECKS_READONLY_KEY" in
    *[!A-Za-z0-9_:/.-]*) echo "ERROR: HEALTHCHECKS_URL/HEALTHCHECKS_READONLY_KEY contain unexpected characters." >&2; exit 1;;
  esac
  cat > /etc/nginx/healthchecks.conf <<EOF
location = /jobs/checks {
    limit_except GET { deny all; }
    proxy_pass $HEALTHCHECKS_URL/api/v3/checks/;
    proxy_set_header X-Api-Key "$HEALTHCHECKS_READONLY_KEY";
    proxy_ssl_verify off;
    proxy_read_timeout 15s;
    add_header Cache-Control "no-store";
}
EOF
  echo "Healthchecks proxy enabled."
else
  rm -f /etc/nginx/healthchecks.conf
fi

# Gatus (radio-pi) proxy for the Health page's Services tile. No key; GET only.
if [ -n "$GATUS_URL" ]; then
  case "$GATUS_URL" in
    *[!A-Za-z0-9_:/.-]*) echo "ERROR: GATUS_URL contains unexpected characters." >&2; exit 1;;
  esac
  cat > /etc/nginx/healthchecks-gatus.conf <<EOF
location = /services/statuses {
    limit_except GET { deny all; }
    proxy_pass $GATUS_URL/api/v1/endpoints/statuses;
    proxy_read_timeout 15s;
    add_header Cache-Control "no-store";
}
EOF
  echo "Gatus proxy enabled."
else
  rm -f /etc/nginx/healthchecks-gatus.conf
fi

python3 /setup-server.py &

exec "$@"
