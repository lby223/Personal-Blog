"""
一次性后台任务注册表

用于把耗时较长的接口（如 Steam 全库导入）从"同步阻塞"改为"提交-轮询"。
任务状态只存内存：进程重启后未完成的任务丢失，前端重新提交即可。
不引入数据库表与迁移，保持依赖面最小。
"""

import asyncio
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Dict, Optional

from app.core.unified_logging import get_logger

logger = get_logger(__name__)

# 已完成任务的保留秒数，超时清理避免内存无限增长
TASK_TTL_SECONDS = 900
# 同时保留的已完成任务上限
MAX_FINISHED_TASKS = 50


@dataclass
class TaskState:
    """单个后台任务的状态"""

    task_id: str
    kind: str
    status: str = "pending"  # pending | running | done | failed
    done: int = 0
    total: int = 0
    message: str = ""
    result: Optional[Dict[str, Any]] = None
    created_at: float = field(default_factory=time.time)
    finished_at: Optional[float] = None

    def to_dict(self) -> Dict[str, Any]:
        return {
            "task_id": self.task_id,
            "kind": self.kind,
            "status": self.status,
            "done": self.done,
            "total": self.total,
            "message": self.message,
            "result": self.result,
        }


class TaskRegistry:
    """进程内一次性任务注册表（单事件循环使用）"""

    def __init__(self) -> None:
        self._tasks: Dict[str, TaskState] = {}
        self._running: Dict[str, asyncio.Task] = {}

    def _cleanup(self) -> None:
        """清理过期的已完成任务"""
        now = time.time()
        stale = [
            tid
            for tid, st in self._tasks.items()
            if st.finished_at and now - st.finished_at > TASK_TTL_SECONDS
        ]
        for tid in stale:
            self._tasks.pop(tid, None)

        finished = [tid for tid, st in self._tasks.items() if st.finished_at]
        if len(finished) > MAX_FINISHED_TASKS:
            finished.sort(key=lambda t: self._tasks[t].finished_at or 0)
            for tid in finished[: len(finished) - MAX_FINISHED_TASKS]:
                self._tasks.pop(tid, None)

    def submit(self, kind: str, coro_factory) -> TaskState:
        """
        提交一个后台任务

        Args:
            kind: 任务类型标识，例如 steam_import
            coro_factory: 接收 TaskState 参数、返回协程的工厂函数。
                         协程内部通过 state.done / state.total / state.message 上报进度

        Returns:
            初始任务状态
        """
        self._cleanup()

        # 同一类型只允许一个任务在跑，避免重复导入打爆 Steam Store API
        for tid, st in self._tasks.items():
            if st.kind == kind and st.status in ("pending", "running"):
                logger.info("任务 %s 已有进行中的实例 %s，复用返回", kind, tid)
                return st

        task_id = uuid.uuid4().hex[:16]
        state = TaskState(task_id=task_id, kind=kind)
        self._tasks[task_id] = state

        async def _runner() -> None:
            state.status = "running"
            try:
                result = await coro_factory(state)
                state.result = result
                state.status = "done"
                if not state.message:
                    state.message = "任务完成"
            except Exception as exc:  # noqa: BLE001 - 后台任务需兜住所有异常
                state.status = "failed"
                state.message = "任务失败: %s" % exc
                logger.error("后台任务 %s(%s) 失败: %s", kind, task_id, exc)
            finally:
                state.finished_at = time.time()

        self._running[task_id] = asyncio.create_task(_runner())
        logger.info("已提交后台任务 %s (%s)", kind, task_id)
        return state

    def get(self, task_id: str) -> Optional[TaskState]:
        """查询任务状态"""
        return self._tasks.get(task_id)

    def latest(self, kind: str) -> Optional[TaskState]:
        """取某类型最近一次任务（便于前端刷新页面后恢复进度）"""
        matched = [st for st in self._tasks.values() if st.kind == kind]
        if not matched:
            return None
        return max(matched, key=lambda s: s.created_at)


# 全局单例
task_registry = TaskRegistry()
