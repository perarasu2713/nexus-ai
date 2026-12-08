"""RAG X-Ray: add optional messages.trace column

Purely additive: one new NULLABLE JSONB column. No existing data is
changed, no table or column is dropped, and old messages simply have
no trace.

Revision ID: d7a1c9e4b2f0
Revises: cb2e741654e0
Create Date: 2026-12-09
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "d7a1c9e4b2f0"
down_revision = "cb2e741654e0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "messages",
        sa.Column("trace", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("messages", "trace")
