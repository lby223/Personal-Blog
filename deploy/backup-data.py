#!/usr/bin/env python3
"""历史业务数据表备份：输出一个可在空库上直接重放的 SQL 文件。

用法: backup-data.py <输出文件>
只导出 *_history 表与所有 alembic_version 以外的记录；结构由模型在建表时创建，
因此备份文件重建结构后按固定顺序插入数据。
"""
import os
import subprocess
import sys

TABLES = [
    "users",
    "refresh_sessions",
    "site_configs",
    "about_pages",
    "about_files",
    "diaries",
    "diary_images",
    "texts",
    "text_analyses",
    "photos",
    "albums",
    "links",
    "music_libraries",
    "music_tracks",
    "anime_watchlist",
    "game_showcase",
    "project_info",
    "project_language",
    "resource_links",
    "skills",
    "skill_periods",
    "sponsors",
    "timelines",
    "md_files",
    "md_files_archive",
    "request_logs",
    "scheduled_tasks",
]


def main() -> int:
    out = sys.argv[1]
    with open(out, "w", encoding="utf-8") as fh:
        fh.write("SET FOREIGN_KEY_CHECKS=0;\n")
        for table in TABLES:
            fh.write(f"-- {table}\n")
            subprocess.run(
                ["mysqldump", "-h", "127.0.0.1",
                 "-u", os.environ["MYSQL_USER"], f"-p{os.environ['MYSQL_PASSWORD']}",
                 "--single-transaction", "--no-create-info",
                 "--skip-triggers", "--complete-insert", "--hex-blob",
                 "--skip-extended-insert", "--compact", "witchblog", table],
                stdout=fh,
                check=True,
            )
        fh.write("SET FOREIGN_KEY_CHECKS=1;\n")
    print(f"[backup-data] 已导出 {len(TABLES)} 张表 -> {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
