"""add steam_play_session last_played_on

Revision ID: e1a7c3d9f204
Revises: d7c4a91e2f60
Create Date: 2026-12-30
"""

from alembic import op
import sqlalchemy as sa


revision = "e1a7c3d9f204"
down_revision = "d7c4a91e2f60"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "steam_play_session",
        sa.Column(
            "last_played_on",
            sa.DateTime(),
            nullable=True,
            comment="相对准确的最近退出日期（取 Steam 概况 lastlogoff）",
        ),
    )


def downgrade() -> None:
    op.drop_column("steam_play_session", "last_played_on")
