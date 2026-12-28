#!/usr/bin/env python3
"""对象存储导出/导入（S3 协议，纯标准库实现）。

用法：
  backup-objects.py <目标目录>            导出桶内全部对象
  restore-objects.py <源目录> [--bucket B] 把目录写回桶

两个入口复制同一份文件即可（脚本按自身文件名判断方向）。

所有连接参数来自环境变量，不含写死地址。
"""
import os
import sys
import hashlib
import hmac
import datetime
import http.client
import urllib.parse

ENDPOINT = os.environ.get("MINIO_ENDPOINT", "127.0.0.1:9000")
ACCESS_KEY = os.environ.get("MINIO_ACCESS_KEY", "")
SECRET_KEY = os.environ.get("MINIO_SECRET_KEY", "")
BUCKET = os.environ.get("MINIO_BUCKET_NAME", "")
SECURE = os.environ.get("MINIO_SECURE", "False").lower() in ("1", "true", "yes")


def _sign(key, msg):
    return hmac.new(key, msg.encode("utf-8"), hashlib.sha256).digest()


def s3_request(method, path, query=None, body=b"", content_type=None):
    """最小 SigV4 请求实现（仅覆盖 GET/PUT 对象与 ListObjectsV2）。"""
    host = ENDPOINT
    query = query or {}
    canonical_uri = urllib.parse.quote(path, safe="/~")
    canonical_qs = "&".join(
        f"{urllib.parse.quote(k, safe='-_.~')}={urllib.parse.quote(str(v), safe='-_.~')}"
        for k, v in sorted(query.items())
    )
    now = datetime.datetime.now(datetime.timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")
    payload_hash = hashlib.sha256(body).hexdigest()
    headers = {
        "host": host,
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amz_date,
    }
    if content_type:
        headers["content-type"] = content_type
    signed_headers = ";".join(sorted(headers))
    canonical_headers = "".join(f"{k}:{headers[k]}\n" for k in sorted(headers))
    canonical_request = "\n".join(
        [method, canonical_uri, canonical_qs, canonical_headers, signed_headers, payload_hash]
    )
    scope = f"{date_stamp}/auto/s3/aws4_request"
    string_to_sign = "\n".join(
        ["AWS4-HMAC-SHA256", amz_date, scope, hashlib.sha256(canonical_request.encode()).hexdigest()]
    )
    k = _sign(("AWS4" + SECRET_KEY).encode(), date_stamp)
    k = _sign(k, "auto")
    k = _sign(k, "s3")
    k = _sign(k, "aws4_request")
    signature = hmac.new(k, string_to_sign.encode(), hashlib.sha256).hexdigest()
    headers["authorization"] = (
        f"AWS4-HMAC-SHA256 Credential={ACCESS_KEY}/{scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}"
    )
    conn_cls = http.client.HTTPSConnection if SECURE else http.client.HTTPConnection
    conn = conn_cls(host, timeout=60)
    url = canonical_uri + (("?" + canonical_qs) if canonical_qs else "")
    conn.request(method, url, body=body, headers={k: v for k, v in headers.items()})
    resp = conn.getresponse()
    return resp, conn


def list_objects(bucket):
    token = None
    while True:
        q = {"list-type": "2", "prefix": ""}
        if token:
            q["continuation-token"] = token
        resp, conn = s3_request("GET", f"/{bucket}", q)
        data = resp.read()
        conn.close()
        if resp.status != 200:
            raise SystemExit(f"列出对象失败：{resp.status} {data[:200]!r}")
        import xml.etree.ElementTree as ET

        root = ET.fromstring(data)
        ns = {"s3": "http://s3.amazonaws.com/doc/2006-03-01/"} if root.tag.startswith("{") else {}
        if ns:
            keys = [e.text for e in root.findall(".//s3:Contents/s3:Key", ns)]
            truncated = (root.findtext(".//s3:IsTruncated", default="false", namespaces=ns) or "false")
            token = root.findtext(".//s3:NextContinuationToken", namespaces=ns)
        else:
            keys = [e.text for e in root.iter("Key")]
            truncated = "false"
            token = None
        for k in keys:
            if k:
                yield k
        if truncated != "true" or not token:
            break


def export_all(dest):
    os.makedirs(dest, exist_ok=True)
    count = 0
    for key in list_objects(BUCKET):
        target = os.path.join(dest, key)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        resp, conn = s3_request("GET", f"/{BUCKET}/{key}")
        body = resp.read()
        conn.close()
        if resp.status != 200:
            print(f"下载失败 {key}: {resp.status}", file=sys.stderr)
            continue
        with open(target, "wb") as fh:
            fh.write(body)
        count += 1
    print(f"已导出 {count} 个对象到 {dest}")


def import_all(src, bucket):
    count = 0
    for root, _dirs, files in os.walk(src):
        for name in files:
            full = os.path.join(root, name)
            key = os.path.relpath(full, src).replace(os.sep, "/")
            with open(full, "rb") as fh:
                body = fh.read()
            resp, conn = s3_request("PUT", f"/{bucket}/{key}", body=body)
            resp.read()
            conn.close()
            if resp.status not in (200, 201):
                print(f"上传失败 {key}: {resp.status}", file=sys.stderr)
            else:
                count += 1
    print(f"已导入 {count} 个对象到 {bucket}")


if __name__ == "__main__":
    if not ACCESS_KEY or not SECRET_KEY or not BUCKET:
        raise SystemExit("缺少 MINIO_ACCESS_KEY / MINIO_SECRET_KEY / MINIO_BUCKET_NAME")
    if len(sys.argv) < 2:
        raise SystemExit("用法：backup-objects.py <目标目录> 或 restore-objects.py <源目录> --bucket B")
    mode = os.path.basename(sys.argv[0])
    if "restore" in mode or "--bucket" in sys.argv:
        bucket = BUCKET
        if "--bucket" in sys.argv:
            bucket = sys.argv[sys.argv.index("--bucket") + 1]
        import_all(sys.argv[1], bucket)
    else:
        export_all(sys.argv[1])
