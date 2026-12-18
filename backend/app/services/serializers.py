"""Shared conversions between validated records and API schemas."""

from __future__ import annotations

from app.models.schemas import Transaction, TransactionIssue
from app.services.validation import RowIssue, ValidatedRecord


def issue_to_schema(issue: RowIssue) -> TransactionIssue:
    return TransactionIssue(
        code=issue.code,
        severity=issue.severity,  # type: ignore[arg-type]
        field=issue.field,
        message=issue.message,
    )


def record_to_transaction(record: ValidatedRecord) -> Transaction:
    return Transaction(
        row=record.row,
        status=record.status,  # type: ignore[arg-type]
        issue_count=len(record.issues),
        issues=[issue_to_schema(issue) for issue in record.issues],
        order_id=record.order_id,
        order_date=record.order_date,
        customer_id=record.customer_id,
        customer_segment=record.customer_segment,
        region=record.region,
        channel=record.channel,
        product_id=record.product_id,
        product_name=record.product_name,
        category=record.category,
        quantity=record.quantity,
        unit_price=record.unit_price,
        discount_pct=record.discount_pct,
        gross_amount=record.gross_amount,
        revenue=record.revenue,
    )
