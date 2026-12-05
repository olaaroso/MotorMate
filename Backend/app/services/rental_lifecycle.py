"""Reconcile rental dates without changing the existing handoff status machine."""
import asyncio
import hashlib
from bson import ObjectId
import logging
import os
from datetime import date, datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from zoneinfo import ZoneInfo
from app.core.database import db_instance

_lock = asyncio.Lock()
log = logging.getLogger(__name__)


def rental_today():
    return datetime.now(ZoneInfo(os.getenv('RENTAL_TIMEZONE', 'America/New_York'))).date()


def late_fee_fields(rental, today):
    if not rental.get('end_date'):
        return {'late_days': 0, 'late_fee': 0.0}
    days = max(0, (today - date.fromisoformat(rental['end_date'])).days)
    fee = (Decimal(str(rental.get('daily_rate', 0))) * days).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    return {'late_days': days, 'late_fee': float(fee)}


async def notify(rental, event, title, message):
    for field, destination in [('owner_id', '/myTools'), ('renter_id', '/rentals')]:
        if rental.get(field):
            key = f"rental:{rental['_id']}:{event}:{field}"
            await db_instance.db['notifications'].update_one({'_id': ObjectId(hashlib.sha256(key.encode()).hexdigest()[:24])}, {'$setOnInsert': {'user_id': rental[field], 'title': title, 'message': message, 'destination': destination, 'is_read': False, 'created_at': datetime.now(timezone.utc).isoformat()}}, upsert=True)


async def reconcile_rentals():
    async with _lock:
        rentals = db_instance.db['tool_rental_requests']
        today = rental_today()
        day = today.isoformat()
        now = datetime.now(timezone.utc).isoformat()
        async for rental in rentals.find({'status': {'$in': ['active', 'pickup_pending']}, 'end_date': {'$lt': day}}):
            fees = late_fee_fields(rental, today) if rental['status'] == 'active' or not rental.get('handoff_issue_open') else {'late_days': 0, 'late_fee': 0.0}
            result = await rentals.update_one({'_id': rental['_id'], 'status': rental['status'], 'end_date': rental['end_date']}, {'$set': {**fees, 'overdue': True}})
            if not result.matched_count:
                continue
            name = rental.get('tool_name', 'Tool')
            await notify(rental, 'overdue', 'Tool Rental Overdue', f'{name} is overdue. Late fees accrue at the original daily rate until physical return is reported.')
            async for other in rentals.find({'listing_id': rental['listing_id'], '_id': {'$ne': rental['_id']}, 'status': {'$in': ['pending', 'approved']}, 'start_date': {'$lte': day}, 'end_date': {'$gt': rental['end_date']}}):
                await rentals.update_one(
                    {'_id': other['_id'], 'status': other['status']},
                    {'$set': {
                        'status': 'cancelled',
                        'cancelled_at': now,
                        'cancellation_reason': 'Previous borrower has not returned the tool on time.',
                        'automatic_cancellation': 'late_overlap',
                        'payment_status': 'hold_voided',
                        'deposit_status': 'voided',
                    }},
                )
        async for rental in rentals.find({'status': {'$in': ['approved', 'pending']}, 'start_date': {'$lt': day}}):
            await rentals.update_one(
                {'_id': rental['_id'], 'status': rental['status']},
                {'$set': {
                    'status': 'cancelled',
                    'cancelled_at': now,
                    'cancellation_reason': 'Pickup date passed without a confirmed handoff.',
                    'automatic_cancellation': 'no_show',
                    'payment_status': 'hold_voided',
                    'deposit_status': 'voided',
                }},
            )
        async for rental in rentals.find({'status': 'cancelled', 'automatic_cancellation': {'$in': ['late_overlap', 'no_show']}, 'automatic_notification_sent': {'$ne': True}}):
            await notify(rental, 'auto_cancel', 'Reservation Automatically Cancelled', f"{rental.get('tool_name', 'Tool')}: {rental['cancellation_reason']}")
            await rentals.update_one({'_id': rental['_id']}, {'$set': {'automatic_notification_sent': True}})


async def rental_lifecycle_worker():
    while True:
        try:
            await reconcile_rentals()
        except Exception:
            log.exception('Rental reconciliation failed')
        await asyncio.sleep(30)