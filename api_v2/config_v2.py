"""Settings for the v2 API, read from environment variables (set them in the Pi's systemd unit, never in this repo).

MS_DATA_DIR         folder for the database, photos and the session secret (default: ./data next to this file)
MS_DB               SQLite file (default: <MS_DATA_DIR>/makerspace_v2.db)
MS_MSDS_DIR         folder holding the MSDS PDFs (a copy of LAB OPERATIONS/Safety/MSDS)
MS_WEB_DIR          the built front end (default: ../web_v2/dist)
MS_GOOGLE_CLIENT_ID the Google OAuth "Web application" client ID used by "Sign in with Google"
MS_ALLOWED_DOMAIN   only accounts from this domain may sign in (default: wesleyan.edu)
MS_OWNER_EMAIL      this account is always Owner (the first admin); everyone else starts as Student
MS_DEV_LOGIN        "1" = allow the local test login (/api/auth/dev). Never set this on the Pi.
MS_PUBLIC_URL       the app's address, for links in emails (e.g. https://ideaslab.example.wesleyan.edu)
MS_SMTP_USER        the lab Gmail address that sends email (incident alerts, badge reminders, card links)
MS_SMTP_PASSWORD    that account's Gmail app password (not its normal password). No user/password = email off.
MS_SMTP_HOST / MS_SMTP_PORT   default smtp.gmail.com / 587
MS_CALENDLY_TOKEN   Calendly personal access token (scopes event_types:read, scheduled_events:read). Empty = workshops off.
MS_BACKUP_DIR       where backups go (default: <MS_DATA_DIR>/backups)
Secrets (the Gmail app password, the Calendly token) go only in the service settings on the Pi, never in a file here.
"""
import os
import pathlib

HERE = pathlib.Path(__file__).resolve().parent


class Config:
    def __init__(self, **over):
        env = os.environ.get
        self.DATA_DIR = pathlib.Path(over.get('DATA_DIR') or env('MS_DATA_DIR') or HERE / 'data')
        self.DB_PATH = pathlib.Path(over.get('DB_PATH') or env('MS_DB') or self.DATA_DIR / 'makerspace_v2.db')
        self.PHOTO_DIR = pathlib.Path(over.get('PHOTO_DIR') or self.DATA_DIR / 'photos')
        self.MSDS_DIR = pathlib.Path(over.get('MSDS_DIR') or env('MS_MSDS_DIR') or self.DATA_DIR / 'msds')
        self.WEB_DIR = pathlib.Path(over.get('WEB_DIR') or env('MS_WEB_DIR') or HERE.parent / 'web_v2' / 'dist')
        self.GOOGLE_CLIENT_ID = over.get('GOOGLE_CLIENT_ID', env('MS_GOOGLE_CLIENT_ID', ''))
        self.ALLOWED_DOMAIN = (over.get('ALLOWED_DOMAIN') or env('MS_ALLOWED_DOMAIN') or 'wesleyan.edu').lower()
        self.OWNER_EMAIL = (over.get('OWNER_EMAIL', env('MS_OWNER_EMAIL', '')) or '').strip().lower()
        self.DEV_LOGIN = bool(over.get('DEV_LOGIN', env('MS_DEV_LOGIN') == '1'))
        self.PIN_IDLE_SECONDS = int(over.get('PIN_IDLE_SECONDS', 300))      # podium staff session ends after 5 idle minutes
        self.PUBLIC_CLOSED_DAYS = 7                                         # "Recently closed reports" window
        self.MAX_PHOTO_BYTES = 6 * 1024 * 1024
        self.TESTING = bool(over.get('TESTING', False))
        self.PUBLIC_URL = (over.get('PUBLIC_URL') or env('MS_PUBLIC_URL') or '').rstrip('/')
        self.SMTP_USER = over.get('SMTP_USER', env('MS_SMTP_USER', ''))
        self.SMTP_PASSWORD = over.get('SMTP_PASSWORD', env('MS_SMTP_PASSWORD', ''))
        self.SMTP_HOST = over.get('SMTP_HOST') or env('MS_SMTP_HOST') or 'smtp.gmail.com'
        self.SMTP_PORT = int(over.get('SMTP_PORT') or env('MS_SMTP_PORT') or 587)
        self.CALENDLY_TOKEN = over.get('CALENDLY_TOKEN', env('MS_CALENDLY_TOKEN', ''))
        self.BACKUP_DIR = pathlib.Path(over.get('BACKUP_DIR') or env('MS_BACKUP_DIR') or self.DATA_DIR / 'backups')
        self.REPORTS_PER_HOUR = 30            # per person / per ID typed; staff and incidents are not limited
        self.INCIDENT_MAILS_PER_HOUR = 10
        self.SWIPE_SECONDS = 600              # reports within 10 minutes of a card swipe are tied to that person
        self.CARD_CONFIRM_HOURS = 48
        self.REMIND_DAYS = 14                 # badge renewal reminder this many days before it expires
        self.CAL_DAYS = 60                    # how far ahead workshop sessions are shown
        self.CAL_CACHE_SECONDS = 300
        self.EXPIRY_WARN_DAYS = 30
        self.OUTBOX = []                      # tests: emails that would have been sent
