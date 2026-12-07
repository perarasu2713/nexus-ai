"""
Outgoing email for NEXUS AI.

The delivery method is chosen by settings.email_backend:
- "console": print the email in the server terminal (development)
- "smtp":    send through an SMTP server (Mailpit locally, or a real
             provider in production)

Sending never raises into the caller: failures are logged, because
emails are sent in the background after the response.
"""

import html
import logging
import smtplib
import ssl
from email.message import EmailMessage

from app.core.config import settings

logger = logging.getLogger(__name__)


def send_email(
    to: str,
    subject: str,
    text_body: str,
    html_body: str | None = None,
) -> None:
    message = EmailMessage()
    message["From"] = settings.email_from
    message["To"] = to
    message["Subject"] = subject
    message.set_content(text_body)

    if html_body:
        message.add_alternative(html_body, subtype="html")

    if settings.email_backend == "console":
        divider = "=" * 72
        print(
            f"\n{divider}\n"
            f"[NEXUS AI EMAIL - console backend, not actually sent]\n"
            f"To: {to}\n"
            f"Subject: {subject}\n\n"
            f"{text_body}\n"
            f"{divider}\n",
            flush=True,
        )
        return

    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as smtp:
        if settings.smtp_starttls:
            smtp.starttls(context=ssl.create_default_context())

        if settings.smtp_username:
            password = (
                settings.smtp_password.get_secret_value()
                if settings.smtp_password
                else ""
            )
            smtp.login(settings.smtp_username, password)

        smtp.send_message(message)


def send_password_reset_email(to: str, full_name: str, reset_link: str) -> None:
    minutes = settings.password_reset_token_minutes
    app_name = settings.app_name

    text_body = (
        f"Hello {full_name},\n\n"
        f"We received a request to reset your {app_name} password.\n"
        f"Open this link to choose a new password (valid for {minutes} minutes):\n\n"
        f"{reset_link}\n\n"
        f"If you did not request this, you can ignore this email. "
        f"Your password will not change.\n"
    )

    safe_name = html.escape(full_name)
    safe_link = html.escape(reset_link, quote=True)

    html_body = f"""\
<!doctype html>
<html>
  <body style="margin:0;padding:32px;background:#0b0b12;font-family:Arial,sans-serif;color:#e5e7eb;">
    <div style="max-width:520px;margin:0 auto;background:#13131d;border:1px solid #26263a;border-radius:16px;padding:32px;">
      <p style="margin:0 0 8px;font-size:12px;letter-spacing:2px;color:#a78bfa;">{html.escape(app_name)}</p>
      <h1 style="margin:0 0 16px;font-size:22px;color:#ffffff;">Reset your password</h1>
      <p style="margin:0 0 16px;line-height:1.6;">Hello {safe_name},</p>
      <p style="margin:0 0 24px;line-height:1.6;">
        We received a request to reset your password. This link is valid for {minutes} minutes and can be used once.
      </p>
      <a href="{safe_link}" style="display:inline-block;background:#7c3aed;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:10px;font-weight:bold;">
        Choose a new password
      </a>
      <p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:#9ca3af;">
        If you did not request this, you can ignore this email. Your password will not change.
      </p>
    </div>
  </body>
</html>
"""

    try:
        send_email(
            to=to,
            subject=f"Reset your {app_name} password",
            text_body=text_body,
            html_body=html_body,
        )
    except Exception:
        logger.exception("Failed to send password reset email.")


def send_verification_email(to: str, full_name: str, verify_link: str) -> None:
    hours = settings.email_verification_token_hours
    app_name = settings.app_name

    text_body = (
        f"Hello {full_name},\n\n"
        f"Welcome to {app_name}. Please confirm your email address by opening "
        f"this link (valid for {hours} hours, single use):\n\n"
        f"{verify_link}\n\n"
        f"If you did not create this account, you can ignore this email.\n"
    )

    safe_name = html.escape(full_name)
    safe_link = html.escape(verify_link, quote=True)

    html_body = f"""\
<!doctype html>
<html>
  <body style="margin:0;padding:32px;background:#0b0b12;font-family:Arial,sans-serif;color:#e5e7eb;">
    <div style="max-width:520px;margin:0 auto;background:#13131d;border:1px solid #26263a;border-radius:16px;padding:32px;">
      <p style="margin:0 0 8px;font-size:12px;letter-spacing:2px;color:#a78bfa;">{html.escape(app_name)}</p>
      <h1 style="margin:0 0 16px;font-size:22px;color:#ffffff;">Verify your email</h1>
      <p style="margin:0 0 16px;line-height:1.6;">Hello {safe_name},</p>
      <p style="margin:0 0 24px;line-height:1.6;">
        Welcome to {html.escape(app_name)}. Please confirm your email address. This link is valid for {hours} hours and can be used once.
      </p>
      <a href="{safe_link}" style="display:inline-block;background:#7c3aed;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:10px;font-weight:bold;">
        Verify email address
      </a>
      <p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:#9ca3af;">
        If you did not create this account, you can ignore this email.
      </p>
    </div>
  </body>
</html>
"""

    try:
        send_email(
            to=to,
            subject=f"Verify your {app_name} email address",
            text_body=text_body,
            html_body=html_body,
        )
    except Exception:
        logger.exception("Failed to send verification email.")


ROLE_DESCRIPTIONS = {
    "admin": "an admin (manage members and settings)",
    "editor": "an editor (upload and manage documents)",
    "viewer": "a viewer (read documents and ask questions)",
}


def send_workspace_invitation_email(
    to: str,
    inviter_name: str,
    workspace_name: str,
    role: str,
    invite_link: str,
) -> None:
    app_name = settings.app_name
    role_text = ROLE_DESCRIPTIONS.get(role, role)

    text_body = (
        f"Hello,\n\n"
        f"{inviter_name} invited you to join the workspace \"{workspace_name}\" "
        f"on {app_name} as {role_text}.\n\n"
        f"Accept the invitation (valid for 7 days, single use):\n\n"
        f"{invite_link}\n\n"
        f"Sign in or create an account with this email address ({to}) to accept.\n"
        f"If you were not expecting this, you can ignore this email.\n"
    )

    safe_inviter = html.escape(inviter_name)
    safe_workspace = html.escape(workspace_name)
    safe_role = html.escape(role_text)
    safe_email = html.escape(to)
    safe_link = html.escape(invite_link, quote=True)

    html_body = f"""\
<!doctype html>
<html>
  <body style="margin:0;padding:32px;background:#0b0b12;font-family:Arial,sans-serif;color:#e5e7eb;">
    <div style="max-width:520px;margin:0 auto;background:#13131d;border:1px solid #26263a;border-radius:16px;padding:32px;">
      <p style="margin:0 0 8px;font-size:12px;letter-spacing:2px;color:#a78bfa;">{html.escape(app_name)}</p>
      <h1 style="margin:0 0 16px;font-size:22px;color:#ffffff;">You're invited to {safe_workspace}</h1>
      <p style="margin:0 0 16px;line-height:1.6;">
        <strong>{safe_inviter}</strong> invited you to join the workspace
        <strong>{safe_workspace}</strong> as {safe_role}.
      </p>
      <p style="margin:0 0 24px;line-height:1.6;">
        Sign in or create an account with <strong>{safe_email}</strong> to accept.
        This link is valid for 7 days and can be used once.
      </p>
      <a href="{safe_link}" style="display:inline-block;background:#7c3aed;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:10px;font-weight:bold;">
        Accept invitation
      </a>
      <p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:#9ca3af;">
        If you were not expecting this invitation, you can ignore this email.
      </p>
    </div>
  </body>
</html>
"""

    try:
        send_email(
            to=to,
            subject=f"{inviter_name} invited you to {workspace_name} on {app_name}",
            text_body=text_body,
            html_body=html_body,
        )
    except Exception:
        logger.exception("Failed to send workspace invitation email.")