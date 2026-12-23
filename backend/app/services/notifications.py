"""Multi-provider Email & SMS/OTP notification service built on Phase 1's with_fallback().

Email chain:  Resend -> Brevo -> SendGrid -> SMTP -> NotificationOutbox(status="pending_retry")
SMS/OTP chain: MSG91 -> Twilio -> Fast2SMS -> Email OTP fallback -> safe disabled flag
Never leaks raw OTP codes in production responses and never raises to block signup/hold flows.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
import logging
import smtplib
import uuid
from typing import Any, Dict, List, Optional

import httpx
from sqlalchemy.orm import Session

from ..config import (
    BREVO_API_KEY,
    FAST2SMS_API_KEY,
    IS_PRODUCTION,
    MSG91_AUTH_KEY,
    MSG91_TEMPLATE_ID,
    NOTIFICATION_FROM_EMAIL,
    RESEND_API_KEY,
    SENDGRID_API_KEY,
    SMTP_HOST,
    SMTP_PASSWORD,
    SMTP_PORT,
    SMTP_USE_TLS,
    SMTP_USER,
    TWILIO_ACCOUNT_SID,
    TWILIO_AUTH_TOKEN,
    TWILIO_FROM_NUMBER,
)
from ..models import NotificationOutbox
from .provider_orchestrator import (
    AllProvidersFailedError,
    ProviderHttpError,
    ProviderSpec,
    redact_sensitive,
    with_fallback,
)

logger = logging.getLogger("medstash.notifications")


def _retry_delay_minutes(attempts: int) -> int:
    return min(60, 2 ** max(0, attempts - 1))


def enqueue_outbox_record(
    db: Session,
    *,
    channel: str,
    recipient: str,
    body: str,
    subject: Optional[str] = None,
    template: Optional[str] = None,
    payload: Optional[Dict[str, Any]] = None,
    last_error: Optional[str] = None,
    attempts: int = 1,
    status: str = "pending_retry",
) -> NotificationOutbox:
    """Persist a failed/deferred notification for retry by the Phase 6 background sweeper."""
    now = datetime.now(timezone.utc)
    record = NotificationOutbox(
        id=f"outbox-{uuid.uuid4().hex[:12]}",
        channel=channel,
        recipient=recipient,
        subject=subject,
        body=body,
        template=template,
        payload_json=payload or {},
        status=status,
        attempts=attempts,
        max_attempts=5,
        last_error=redact_sensitive(last_error or "") if last_error else None,
        next_retry_at=now + timedelta(minutes=_retry_delay_minutes(attempts)),
        created_at=now,
        updated_at=now,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return record


async def _send_via_resend(to_email: str, subject: str, body: str, timeout_s: float) -> Dict[str, Any]:
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {RESEND_API_KEY}", "Content-Type": "application/json"},
            json={"from": NOTIFICATION_FROM_EMAIL, "to": [to_email], "subject": subject, "text": body},
        )
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, resp.text)
    return {"id": resp.json().get("id"), "provider": "resend"}


async def _send_via_brevo(to_email: str, subject: str, body: str, timeout_s: float) -> Dict[str, Any]:
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.post(
            "https://api.brevo.com/v3/smtp/email",
            headers={"api-key": str(BREVO_API_KEY), "Content-Type": "application/json"},
            json={
                "sender": {"email": NOTIFICATION_FROM_EMAIL},
                "to": [{"email": to_email}],
                "subject": subject,
                "textContent": body,
            },
        )
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, resp.text)
    return {"id": resp.json().get("messageId"), "provider": "brevo"}


async def _send_via_sendgrid(to_email: str, subject: str, body: str, timeout_s: float) -> Dict[str, Any]:
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.post(
            "https://api.sendgrid.com/v3/mail/send",
            headers={"Authorization": f"Bearer {SENDGRID_API_KEY}", "Content-Type": "application/json"},
            json={
                "personalizations": [{"to": [{"email": to_email}]}],
                "from": {"email": NOTIFICATION_FROM_EMAIL},
                "subject": subject,
                "content": [{"type": "text/plain", "value": body}],
            },
        )
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, resp.text)
    return {"id": resp.headers.get("X-Message-Id"), "provider": "sendgrid"}


def _smtp_send_sync(to_email: str, subject: str, body: str, timeout_s: float) -> Dict[str, Any]:
    msg = EmailMessage()
    msg["From"] = NOTIFICATION_FROM_EMAIL
    msg["To"] = to_email
    msg["Subject"] = subject
    msg.set_content(body)
    with smtplib.SMTP(host=str(SMTP_HOST), port=SMTP_PORT, timeout=timeout_s) as server:
        if SMTP_USE_TLS:
            server.starttls()
        server.login(str(SMTP_USER), str(SMTP_PASSWORD))
        server.send_message(msg)
    return {"id": None, "provider": "smtp"}


async def _send_via_smtp(to_email: str, subject: str, body: str, timeout_s: float) -> Dict[str, Any]:
    return await asyncio.to_thread(_smtp_send_sync, to_email, subject, body, timeout_s)


def build_email_providers(to_email: str, subject: str, body: str) -> List[ProviderSpec[Dict[str, Any]]]:
    return [
        ProviderSpec(
            name="resend",
            is_configured=lambda: bool(RESEND_API_KEY),
            execute=lambda t: _send_via_resend(to_email, subject, body, t),
            max_retries=1,
        ),
        ProviderSpec(
            name="brevo",
            is_configured=lambda: bool(BREVO_API_KEY),
            execute=lambda t: _send_via_brevo(to_email, subject, body, t),
            max_retries=1,
        ),
        ProviderSpec(
            name="sendgrid",
            is_configured=lambda: bool(SENDGRID_API_KEY),
            execute=lambda t: _send_via_sendgrid(to_email, subject, body, t),
            max_retries=1,
        ),
        ProviderSpec(
            name="smtp",
            is_configured=lambda: bool(SMTP_HOST and SMTP_USER and SMTP_PASSWORD),
            execute=lambda t: _send_via_smtp(to_email, subject, body, t),
            max_retries=0,
        ),
    ]


async def send_email_with_fallback(
    *,
    to_email: str,
    subject: str,
    body: str,
    db: Optional[Session] = None,
    template: Optional[str] = None,
    providers_override: Optional[List[ProviderSpec[Dict[str, Any]]]] = None,
) -> Dict[str, Any]:
    """Send an email through Resend -> Brevo -> SendGrid -> SMTP, queuing to NotificationOutbox on failure."""
    providers = providers_override if providers_override is not None else build_email_providers(to_email, subject, body)
    try:
        result = await with_fallback(providers, timeout_seconds=4.5)
        return {
            "sent": True,
            "status": "sent",
            "queuedOutboxId": None,
            "meta": result.meta,
        }
    except AllProvidersFailedError as exc:
        all_skipped = all(a.get("status") == "skipped" and a.get("error") == "not_configured" for a in exc.attempted_providers)
        err_msg = "No email provider configured" if all_skipped else str(exc.last_error or exc)
        outbox_id: Optional[str] = None
        if db is not None:
            row = enqueue_outbox_record(
                db,
                channel="email",
                recipient=to_email,
                subject=subject,
                body=body,
                template=template,
                last_error=err_msg,
                status="pending_retry",
            )
            outbox_id = row.id
        logger.warning("Email deferred to outbox (to=%s, reason=%s)", redact_sensitive(to_email), redact_sensitive(err_msg))
        return {
            "sent": False,
            "status": "pending_retry",
            "queuedOutboxId": outbox_id,
            "error": redact_sensitive(err_msg),
            "attemptedProviders": exc.attempted_providers,
        }


async def _send_sms_msg91(phone: str, otp_code: str, timeout_s: float) -> Dict[str, Any]:
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.post(
            "https://control.msg91.com/api/v5/otp",
            headers={"authkey": str(MSG91_AUTH_KEY), "Content-Type": "application/json"},
            json={"template_id": MSG91_TEMPLATE_ID, "mobile": phone, "otp": otp_code},
        )
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, resp.text)
    return {"provider": "msg91"}


async def _send_sms_twilio(phone: str, message: str, timeout_s: float) -> Dict[str, Any]:
    async with httpx.AsyncClient(timeout=timeout_s, auth=(str(TWILIO_ACCOUNT_SID), str(TWILIO_AUTH_TOKEN))) as client:
        resp = await client.post(
            f"https://api.twilio.com/2010-04-01/Accounts/{TWILIO_ACCOUNT_SID}/Messages.json",
            data={"From": str(TWILIO_FROM_NUMBER), "To": phone, "Body": message},
        )
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, resp.text)
    return {"provider": "twilio"}


async def _send_sms_fast2sms(phone: str, otp_code: str, timeout_s: float) -> Dict[str, Any]:
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.post(
            "https://www.fast2sms.com/dev/bulkV2",
            headers={"authorization": str(FAST2SMS_API_KEY), "Content-Type": "application/json"},
            json={"route": "otp", "variables_values": otp_code, "numbers": phone},
        )
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, resp.text)
    return {"provider": "fast2sms"}


async def send_sms_otp_with_fallback(
    *,
    phone: str,
    otp_code: str,
    fallback_email: Optional[str] = None,
    db: Optional[Session] = None,
) -> Dict[str, Any]:
    """Send OTP via MSG91 -> Twilio -> Fast2SMS -> Email OTP -> safe disabled status.

    Never leaks raw OTP codes in production responses.
    """
    message = f"Your MedStash verification code is {otp_code}. It expires in 10 minutes."
    sms_providers: List[ProviderSpec[Dict[str, Any]]] = [
        ProviderSpec(
            name="msg91",
            is_configured=lambda: bool(MSG91_AUTH_KEY and MSG91_TEMPLATE_ID),
            execute=lambda t: _send_sms_msg91(phone, otp_code, t),
            max_retries=1,
        ),
        ProviderSpec(
            name="twilio",
            is_configured=lambda: bool(TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER),
            execute=lambda t: _send_sms_twilio(phone, message, t),
            max_retries=1,
        ),
        ProviderSpec(
            name="fast2sms",
            is_configured=lambda: bool(FAST2SMS_API_KEY),
            execute=lambda t: _send_sms_fast2sms(phone, otp_code, t),
            max_retries=1,
        ),
    ]

    try:
        res = await with_fallback(sms_providers, timeout_seconds=4.0)
        return {"sent": True, "disabled": False, "channel": "sms", "status": "sent", "meta": res.meta}
    except AllProvidersFailedError as sms_exc:
        if fallback_email:
            email_res = await send_email_with_fallback(
                to_email=fallback_email,
                subject="MedStash Verification Code",
                body=message,
                db=db,
                template="otp_fallback",
            )
            if email_res.get("sent"):
                return {
                    "sent": True,
                    "disabled": False,
                    "channel": "email_fallback",
                    "status": "sent",
                    "meta": email_res.get("meta"),
                }

        # Safe disabled response: NEVER include raw OTP code in production
        response: Dict[str, Any] = {
            "sent": False,
            "disabled": True,
            "channel": "none",
            "status": "disabled",
            "message": "SMS/OTP delivery is disabled or temporarily unavailable.",
            "attemptedProviders": sms_exc.attempted_providers,
        }
        if not IS_PRODUCTION:
            response["devNote"] = "Configure MSG91/Twilio/Fast2SMS or email provider to enable live OTP delivery."
        return response


async def process_outbox_batch(db: Session, *, limit: int = 20) -> Dict[str, int]:
    """Retry due NotificationOutbox rows (designed for Phase 6 background sweeper)."""
    now = datetime.now(timezone.utc)
    due_rows = (
        db.query(NotificationOutbox)
        .filter(
            NotificationOutbox.status == "pending_retry",
            NotificationOutbox.attempts < NotificationOutbox.max_attempts,
            (NotificationOutbox.next_retry_at.is_(None)) | (NotificationOutbox.next_retry_at <= now),
        )
        .order_by(NotificationOutbox.created_at.asc())
        .limit(limit)
        .all()
    )

    stats = {"processed": 0, "sent": 0, "rescheduled": 0, "failed": 0}
    for row in due_rows:
        stats["processed"] += 1
        row.attempts += 1
        row.updated_at = now

        if row.channel != "email":
            row.status = "failed"
            row.last_error = f"Unsupported outbox channel: {row.channel}"
            stats["failed"] += 1
            continue

        outcome = await send_email_with_fallback(
            to_email=row.recipient,
            subject=row.subject or "MedStash Notification",
            body=row.body,
            db=None,  # Already in outbox
        )
        if outcome.get("sent"):
            row.status = "sent"
            row.provider = (outcome.get("meta") or {}).get("provider")
            row.sent_at = datetime.now(timezone.utc)
            row.last_error = None
            stats["sent"] += 1
        elif row.attempts >= row.max_attempts:
            row.status = "failed"
            row.last_error = redact_sensitive(str(outcome.get("error") or "delivery failed"))
            stats["failed"] += 1
        else:
            row.next_retry_at = datetime.now(timezone.utc) + timedelta(minutes=_retry_delay_minutes(row.attempts))
            row.last_error = redact_sensitive(str(outcome.get("error") or "delivery failed"))
            stats["rescheduled"] += 1

    db.commit()
    return stats
