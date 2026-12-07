"""make audit_logs append only

Revision ID: 3ffc3a7623d4
Revises:
Create Date: 2026-12-07

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "3ffc3a7623d4"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Block UPDATE, DELETE and TRUNCATE on audit_logs."""
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.prevent_audit_log_modification()
        RETURNS trigger
        LANGUAGE plpgsql
        AS $$
        BEGIN
            IF TG_OP = 'UPDATE' THEN
                -- The only permitted change: ON DELETE SET NULL
                -- when a user account is deleted.
                IF OLD.user_id IS NOT NULL
                   AND NEW.user_id IS NULL
                   AND NEW.id = OLD.id
                   AND NEW.action = OLD.action
                   AND NEW.resource_type IS NOT DISTINCT FROM OLD.resource_type
                   AND NEW.resource_id IS NOT DISTINCT FROM OLD.resource_id
                   AND NEW.details IS NOT DISTINCT FROM OLD.details
                   AND NEW.created_at = OLD.created_at
                THEN
                    RETURN NEW;
                END IF;
            END IF;

            RAISE EXCEPTION 'audit_logs is append-only: % is not allowed', TG_OP
                USING ERRCODE = '42501';
        END;
        $$;
        """
    )

    op.execute(
        """
        CREATE TRIGGER audit_logs_prevent_update_delete
        BEFORE UPDATE OR DELETE ON public.audit_logs
        FOR EACH ROW
        EXECUTE FUNCTION public.prevent_audit_log_modification();
        """
    )

    op.execute(
        """
        CREATE TRIGGER audit_logs_prevent_truncate
        BEFORE TRUNCATE ON public.audit_logs
        FOR EACH STATEMENT
        EXECUTE FUNCTION public.prevent_audit_log_modification();
        """
    )


def downgrade() -> None:
    """Remove the append-only protection."""
    op.execute(
        "DROP TRIGGER IF EXISTS audit_logs_prevent_truncate ON public.audit_logs;"
    )
    op.execute(
        "DROP TRIGGER IF EXISTS audit_logs_prevent_update_delete ON public.audit_logs;"
    )
    op.execute(
        "DROP FUNCTION IF EXISTS public.prevent_audit_log_modification();"
    )