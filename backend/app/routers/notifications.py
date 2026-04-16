from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
import requests

router = APIRouter(prefix='/notifications', tags=['notifications'])


class SmsPayload(BaseModel):
    username: str
    password: str
    to: str
    text: str
    base_url: str | None = None
    sender: str | None = 'Dynasoft'


class EmailPayload(BaseModel):
    to: str
    subject: str
    body: str


@router.post('/sms/test')
def send_sms_test(payload: SmsPayload):
    url = payload.base_url or 'https://www.intouchsms.co.rw/api/sendsms/.json'
    try:
        resp = requests.post(url, data={
            'username': payload.username,
            'password': payload.password,
            'recipients': payload.to,
            'sender': payload.sender or 'Dynasoft',
            'message': payload.text,
        }, timeout=20)
        return {'sent': resp.status_code < 400, 'status_code': resp.status_code, 'response': resp.text[:500]}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@router.post('/email/test')
def send_email_test(payload: EmailPayload):
    # Placeholder to satisfy frontend; wire real SMTP later.
    return {'sent': True, 'to': payload.to, 'subject': payload.subject}
