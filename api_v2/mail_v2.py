"""Sending email from the lab's Gmail account (an app password, kept in the Pi's service settings).

Email is off until MS_SMTP_USER and MS_SMTP_PASSWORD are set; then nothing fails because of email: a message that
can't be sent is logged and the action that wanted it still goes through. In tests (cfg.TESTING) messages are kept in
cfg.OUTBOX instead of being sent.
"""
import logging
import smtplib
from email.message import EmailMessage

log = logging.getLogger('makerspace.mail')


def enabled(cfg):
    return bool(cfg.TESTING or (cfg.SMTP_USER and cfg.SMTP_PASSWORD))


def send(cfg, to, subject, body):
    """Send one plain-text email. `to` is an address or a list. Returns True if it went (or was recorded in tests)."""
    to = [to] if isinstance(to, str) else [t for t in to if t]
    if not to or not enabled(cfg):
        return False
    if cfg.TESTING:
        cfg.OUTBOX.append({'to': to, 'subject': subject, 'body': body})
        return True
    msg = EmailMessage()
    msg['From'] = 'IDEAS Lab <%s>' % cfg.SMTP_USER
    msg['To'] = ', '.join(to)
    msg['Subject'] = subject
    msg.set_content(body)
    try:
        with smtplib.SMTP(cfg.SMTP_HOST, cfg.SMTP_PORT, timeout=20) as s:
            s.starttls()
            s.login(cfg.SMTP_USER, cfg.SMTP_PASSWORD)
            s.send_message(msg)
        return True
    except (smtplib.SMTPException, OSError) as e:
        log.error('Email to %s failed: %s', to, e)
        return False
