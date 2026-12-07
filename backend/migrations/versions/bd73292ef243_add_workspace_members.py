"""add workspace members

Creates workspace_members and backfills one 'owner' membership for every
existing workspace (from workspaces.owner_id). Only adds data: no
existing row in any other table is changed or deleted.

Revision ID: bd73292ef243
Revises: 8da42113164d
Create Date: 2026-12-07 21:20:17.020243

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'bd73292ef243'
down_revision: Union[str, Sequence[str], None] = '8da42113164d'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('workspace_members',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('workspace_id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('role', sa.String(length=20), nullable=False),
    sa.Column('invited_by_id', sa.UUID(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.CheckConstraint("role IN ('owner', 'admin', 'editor', 'viewer')", name='ck_workspace_members_role'),
    sa.ForeignKeyConstraint(['invited_by_id'], ['users.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['workspace_id'], ['workspaces.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('workspace_id', 'user_id', name='uq_workspace_members_workspace_user')
    )
    op.create_index(op.f('ix_workspace_members_user_id'), 'workspace_members', ['user_id'], unique=False)
    op.create_index(op.f('ix_workspace_members_workspace_id'), 'workspace_members', ['workspace_id'], unique=False)
    op.create_index('uq_workspace_members_one_owner', 'workspace_members', ['workspace_id'], unique=True, postgresql_where=sa.text("role = 'owner'"))

    # Backfill: every existing workspace gets its current owner as an
    # 'owner' member. Reads workspaces, inserts into the new table only.
    op.execute(
        """
        INSERT INTO workspace_members (id, workspace_id, user_id, role, created_at, updated_at)
        SELECT gen_random_uuid(), w.id, w.owner_id, 'owner', w.created_at, now()
        FROM workspaces w
        ON CONFLICT (workspace_id, user_id) DO NOTHING
        """
    )


def downgrade() -> None:
    """Downgrade schema.

    Dropping the table also removes the backfilled rows; they can be
    recreated from workspaces.owner_id, so nothing is lost.
    """
    op.drop_index('uq_workspace_members_one_owner', table_name='workspace_members', postgresql_where=sa.text("role = 'owner'"))
    op.drop_index(op.f('ix_workspace_members_workspace_id'), table_name='workspace_members')
    op.drop_index(op.f('ix_workspace_members_user_id'), table_name='workspace_members')
    op.drop_table('workspace_members')