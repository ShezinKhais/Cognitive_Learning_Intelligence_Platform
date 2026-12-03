"""Keep how long each camera sensor actually reported in a summary window.

A window's face and gaze ratios are averaged over the seconds that sensor
reported, which can be less than the window. Storing those seconds lets the
lecturer's camera results weight each reading by its real duration. Older
rows keep NULL: their sensor durations were never recorded.
"""

import sqlalchemy as sa
from alembic import op

revision = "8f79cf4c0dbb"
down_revision = "bda113e57c90"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("attention_signal_summary", sa.Column("face_seconds", sa.Float(), nullable=True))
    op.add_column("attention_signal_summary", sa.Column("gaze_seconds", sa.Float(), nullable=True))
    op.create_check_constraint(
        "ck_attention_signal_summary_face_seconds",
        "attention_signal_summary",
        "face_seconds IS NULL OR face_seconds >= 0",
    )
    op.create_check_constraint(
        "ck_attention_signal_summary_gaze_seconds",
        "attention_signal_summary",
        "gaze_seconds IS NULL OR gaze_seconds >= 0",
    )


def downgrade() -> None:
    op.drop_constraint(
        "ck_attention_signal_summary_gaze_seconds", "attention_signal_summary", type_="check"
    )
    op.drop_constraint(
        "ck_attention_signal_summary_face_seconds", "attention_signal_summary", type_="check"
    )
    op.drop_column("attention_signal_summary", "gaze_seconds")
    op.drop_column("attention_signal_summary", "face_seconds")
