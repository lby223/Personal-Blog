"""add theme assets config

Revision ID: e1a2b3c4d5f6
Revises: d7c4a91e2f60
Create Date: 2026-12-28
"""

from alembic import op
import sqlalchemy as sa

revision = "e1a2b3c4d5f6"
down_revision = "d7c4a91e2f60"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 主题素材统一存成 JSON 文本，避免为每个素材单独建列。
    # 结构: {"banner":{"desktop":{"light":[],"dark":[]},"mobile":{...},"enabled":bool,"interval":int},
    #        "background":{"light":"","dark":""},"themeColor":""}
    op.add_column(
        "site_configs",
        sa.Column(
            "theme_assets",
            sa.Text(),
            nullable=True,
            comment="主题素材配置(JSON)",
        ),
    )


def downgrade() -> None:
    op.drop_column("site_configs", "theme_assets")
