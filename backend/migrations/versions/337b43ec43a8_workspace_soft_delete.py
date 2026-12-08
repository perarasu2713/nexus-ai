"""workspace soft delete

Adds two nullable columns to workspaces (deleted_at, deleted_by_id).
Existing rows get NULL = "not deleted". No existing data is changed.

Revision ID: 337b43ec43a8
Revises: c38461144b02
Create Date: 2026-12-08

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '337b43ec43a8'
down_revision: Union[str, Sequence[str], None] = 'c38461144b02'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

FK_NAME = 'fk_workspaces_deleted_by_id_users'


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('workspaces', sa.Column('deleted_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('workspaces', sa.Column('deleted_by_id', sa.UUID(), nullable=True))
    op.create_index(op.f('ix_workspaces_deleted_at'), 'workspaces', ['deleted_at'], unique=False)
    op.create_foreign_key(
        FK_NAME, 'workspaces', 'users', ['deleted_by_id'], ['id'], ondelete='SET NULL'
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint(FK_NAME, 'workspaces', type_='foreignkey')
    op.drop_index(op.f('ix_workspaces_deleted_at'), table_name='workspaces')
    op.drop_column('workspaces', 'deleted_by_id')
    op.drop_column('workspaces', 'deleted_at')