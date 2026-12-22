"""Pure WAHA chat and message mapping for the phone inbox."""

import re
import uuid
from datetime import datetime, timezone


def chat_snapshot_row(branch_id: str, row: dict, synced_at: str):
    if not isinstance(row, dict):
        return None
    chat_id = row.get('id') or row.get('chatId')
    if not isinstance(chat_id, str) or not re.fullmatch(r'\d+@c\.us', chat_id):
        return None
    raw_chat = row.get('_chat') if isinstance(row.get('_chat'), dict) else {}
    unread = row.get('unreadCount')
    if unread is None:
        unread = raw_chat.get('unreadCount')
    if isinstance(unread, bool) or not isinstance(unread, int) or unread < -1:
        unread = None
    elif unread == -1:
        unread = 1
    phone = chat_id.split('@')[0]
    last = row.get('lastMessage') if isinstance(row.get('lastMessage'), dict) else {}
    timestamp = last.get('timestamp') or row.get('timestamp')
    try:
        last_at = datetime.fromtimestamp(int(timestamp), timezone.utc).isoformat()
    except (TypeError, ValueError, OverflowError, OSError):
        last_at = None
    data = {
        'id': f'{branch_id}:{phone}', 'branch_id': branch_id, 'phone': phone,
        'remote_jid': chat_id, 'provider': 'waha', 'phone_mirrored': True,
        'phone_unread_known': unread is not None, 'phone_unread_count': unread,
        'phone_synced_at': synced_at, 'recent_unread_count': None,
    }
    if unread is not None:
        data['unread_count'] = unread
    name = row.get('name')
    if isinstance(name, str) and name.strip() and '@lid' not in name:
        data['contact_name'] = name.strip()
    if last:
        body = last.get('body') or last.get('text')
        data['last_message'] = body if isinstance(body, str) and body else f"[{last.get('type') or 'message'}]"
        data['last_direction'] = 'outbound' if last.get('fromMe') else 'inbound'
    if last_at:
        data['last_message_at'] = last_at
    return data


def recent_unread_count(messages):
    if not isinstance(messages, list) or not messages:
        return None
    count = 0
    for message in messages:
        if not isinstance(message, dict):
            return None
        if message.get('fromMe') is True:
            continue
        if message.get('fromMe') is not False:
            return None
        if isinstance(message.get('isRead'), bool):
            unread = not message['isRead']
        elif isinstance(message.get('isUnread'), bool):
            unread = message['isUnread']
        elif message.get('ackName') in {'READ', 'PLAYED'}:
            unread = False
        elif message.get('ackName') in {'PENDING', 'SERVER', 'DEVICE'}:
            unread = True
        elif type(message.get('ack')) is int and message['ack'] >= 0:
            unread = message['ack'] < 3
        else:
            return None
        count += int(unread)
    return count


def history_document(conversation: dict, record: dict, now: str, message_id: str):
    """Map a provider message without invoking inbound webhook behavior."""
    try:
        stamp = float(record.get('timestamp'))
        if stamp > 1e12:
            stamp /= 1000
        created_at = datetime.fromtimestamp(stamp, timezone.utc).isoformat()
    except (TypeError, ValueError, OverflowError, OSError):
        return None
    raw_text = record.get('text')
    body = record.get('body') or (
        raw_text.get('body') if isinstance(raw_text, dict)
        else raw_text if isinstance(raw_text, str) else ''
    )
    kind = record.get('type') or 'text'
    media = record.get('media') if isinstance(record.get('media'), dict) else {}
    return {
        'id': str(uuid.uuid4()), 'conversation_id': conversation['id'],
        'branch_id': conversation['branch_id'], 'provider': 'waha',
        'waha_message_id': message_id, 'provider_message_id': message_id,
        'phone': conversation.get('phone'),
        'direction': 'outbound' if record['fromMe'] else 'inbound',
        'type': kind, 'body': body if isinstance(body, str) else '',
        'media_id': media.get('url') if media else None,
        'media_url': media.get('url') if media else None,
        'mime_type': media.get('mimetype'), 'filename': media.get('filename'),
        'status': 'sent' if record['fromMe'] else 'received',
        'unread': False, 'created_at': created_at, 'received_at': now,
        'source': 'phone_history', 'view_once': False,
    }
