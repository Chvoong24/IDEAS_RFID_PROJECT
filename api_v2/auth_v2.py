"""Who is asking: Google sign-in (Wesleyan accounts), the podium staff PIN, roles.

- Phones and laptops: "Sign in with Google" in the browser gives an ID token; we check it with Google and keep the
  person's email in a signed session cookie.
- The podium: anyone may report without signing in. Staff unlock staff tools there with the shared PIN + their
  initials; that session ends after PIN_IDLE_SECONDS without activity. The PIN is stored only as a salted hash
  (settings table), never in a file.
"""
import base64
import hashlib
import hmac
import os
import time

import requests

ROLES = ['student', 'manager', 'admin', 'owner']
RANK = {r: i for i, r in enumerate(ROLES)}
PIN_ITER = 200_000


class AuthError(Exception):
    status = 401


class Forbidden(Exception):
    status = 403


# ---------- Google ID tokens ----------
TOKENINFO = 'https://oauth2.googleapis.com/tokeninfo'


def verify_google_token(credential, client_id, domain, fetch=None):
    """Check a "Sign in with Google" ID token with Google. Returns {email, name}. `fetch(url, params)` is replaceable in tests."""
    if not client_id:
        raise AuthError('Google sign-in is not set up on this server yet (MS_GOOGLE_CLIENT_ID).')
    if not credential or len(credential) > 5000:
        raise AuthError('Sign-in failed. Please try again.')
    if fetch is None:
        def fetch(url, params):
            r = requests.get(url, params=params, timeout=10)
            return r.status_code, r.json()
    status, info = fetch(TOKENINFO, {'id_token': credential})
    if status != 200 or not isinstance(info, dict):
        raise AuthError('Sign-in failed. Please try again.')
    email = str(info.get('email', '')).strip().lower()
    if info.get('aud') != client_id:
        raise AuthError('Sign-in failed (this sign-in was not for this app).')
    if info.get('iss') not in ('accounts.google.com', 'https://accounts.google.com'):
        raise AuthError('Sign-in failed.')
    if str(info.get('email_verified')).lower() != 'true':
        raise AuthError('Your Google account email is not verified.')
    try:
        if int(info.get('exp', 0)) < time.time():
            raise AuthError('Sign-in expired. Please try again.')
    except (TypeError, ValueError):
        raise AuthError('Sign-in failed.')
    if not email.endswith('@' + domain) or info.get('hd', domain) != domain:
        raise AuthError('Please sign in with your @' + domain + ' account.')
    return {'email': email, 'name': str(info.get('name', '')).strip()}


# ---------- podium PIN ----------
def hash_pin(pin):
    salt = os.urandom(16)
    h = hashlib.pbkdf2_hmac('sha256', pin.encode(), salt, PIN_ITER)
    return 'pbkdf2$%d$%s$%s' % (PIN_ITER, base64.b64encode(salt).decode(), base64.b64encode(h).decode())


def check_pin(pin, stored):
    try:
        _, iters, salt, h = stored.split('$')
        got = hashlib.pbkdf2_hmac('sha256', str(pin).encode(), base64.b64decode(salt), int(iters))
        return hmac.compare_digest(got, base64.b64decode(h))
    except (ValueError, TypeError):
        return False


def valid_new_pin(pin):
    return isinstance(pin, str) and pin.isdigit() and 6 <= len(pin) <= 12


# ---------- roles ----------
def at_least(me, role):
    return RANK.get(me.get('role', 'student'), 0) >= RANK[role]


def require(me, role, own_account=False):
    """Raise unless `me` has at least `role`. own_account=True: a podium PIN session is not enough."""
    if not me.get('email') and not me.get('viaPin'):
        raise AuthError('Please sign in first.')
    if not at_least(me, role):
        raise Forbidden('You do not have permission to do that.')
    if own_account and me.get('viaPin'):
        raise Forbidden('Sign in with your own account to do that (not the podium PIN).')
