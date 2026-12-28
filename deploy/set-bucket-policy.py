"""以 RustFS root 身份重建桶公开读策略。

背景：RustFS 的签名校验对应用用户的 PUT/GET ?policy 与 HEAD 桶请求不兼容
（SignatureDoesNotMatch / AccessDenied），而 root 账号读写策略正常。
运维脚本在部署时以 root 身份写一次策略，应用运行时不再依赖写策略能力。
"""
import json
import sys

from minio import Minio
from minio.error import S3Error
from app.core.config import settings
from app.core.storage_paths import (
    DIARY_IMAGES_PREFIX,
    DIARY_IMAGES_V2_PREFIX,
    PUBLIC_READ_PREFIXES,
)

_PUBLIC_PRINCIPALS = ("*", {"AWS": "*"}, {"AWS": ["*"]})


def _load_root_credentials() -> tuple[str, str]:
    vals = {}
    with open("/etc/witchblog/rustfs.env", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                key, value = line.split("=", 1)
                vals[key.strip()] = value.strip().strip('"').strip("'")
    return vals["RUSTFS_ACCESS_KEY"], vals["RUSTFS_SECRET_KEY"]


def _is_public(statement: dict) -> bool:
    return (
        statement.get("Effect") == "Allow"
        and "s3:GetObject" in statement.get("Action", [])
        and statement.get("Principal") in _PUBLIC_PRINCIPALS
    )


def main() -> int:
    access_key, secret_key = _load_root_credentials()
    client = Minio(
        settings.MINIO_ENDPOINT,
        access_key=access_key,
        secret_key=secret_key,
        secure=settings.MINIO_SECURE,
        region="",
    )
    bucket = settings.MINIO_BUCKET_NAME
    if not client.bucket_exists(bucket):
        print(f"[bucket-policy] 桶不存在: {bucket}", file=sys.stderr)
        return 1

    try:
        current = json.loads(client.get_bucket_policy(bucket))
    except S3Error as exc:
        print(f"[bucket-policy] 读取现有策略失败（视为空）: {exc.code}")
        current = {"Version": "2012-10-17", "Statement": []}

    resources = [f"arn:aws:s3:::{bucket}/{prefix}*" for prefix in PUBLIC_READ_PREFIXES]
    resources += [
        f"arn:aws:s3:::{bucket}/{prefix}*/*"
        for prefix in (DIARY_IMAGES_PREFIX, DIARY_IMAGES_V2_PREFIX)
    ]
    kept = [s for s in current.get("Statement", []) if not _is_public(s)]
    kept.append(
        {
            "Effect": "Allow",
            "Principal": {"AWS": ["*"]},
            "Action": ["s3:GetObject"],
            "Resource": sorted(set(resources)),
        }
    )
    client.set_bucket_policy(
        bucket, json.dumps({"Version": "2012-10-17", "Statement": kept})
    )
    readback = json.loads(client.get_bucket_policy(bucket))
    print(f"[bucket-policy] 已写入，语句数 {len(readback.get('Statement', []))}，桶 {bucket}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
