"""On-demand shared camera streams: one ffmpeg decoder per active camera.

Opening Camera Feed subscribes to a camera's shared stream. The decoder starts on
the first subscriber and stops after the last subscriber has been gone for a
short idle grace period. Multiple viewers always share one ffmpeg process.
"""

from __future__ import annotations

import asyncio
import logging
from collections import defaultdict

from .cameras import CAMERAS, live_stream_args

logger = logging.getLogger("bore-camera-streams")
CAMERA_STREAM_IDLE_SECONDS = 120.0


class CameraStreamHub:
    def __init__(self, idle_timeout: float = CAMERA_STREAM_IDLE_SECONDS):
        self.idle_timeout = idle_timeout
        self._tasks: dict[tuple[str, str], asyncio.Task] = {}
        self._idle_timers: dict[tuple[str, str], asyncio.Task] = {}
        self._subscribers: dict[tuple[str, str], set[asyncio.Queue]] = defaultdict(set)
        self._latest: dict[tuple[str, str], bytes] = {}
        self._lock = asyncio.Lock()
        self._start_slots = asyncio.Semaphore(3)
        self._stopping = False

    async def start(self):
        """Prepare the hub. Streams are intentionally started on demand."""
        self._stopping = False

    async def stop(self):
        self._stopping = True
        for timer in list(self._idle_timers.values()):
            timer.cancel()
        self._idle_timers.clear()
        tasks = list(self._tasks.values())
        for task in tasks:
            task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
        self._tasks.clear()
        self._subscribers.clear()
        self._latest.clear()

    async def subscribe(self, camera_id: str, quality: str = "low") -> asyncio.Queue:
        key = (camera_id, quality)
        async with self._lock:
            timer = self._idle_timers.pop(key, None)
            if timer and not timer.done():
                timer.cancel()
            queue: asyncio.Queue = asyncio.Queue(maxsize=1)
            self._subscribers[key].add(queue)
            latest = self._latest.get(key)
            if latest:
                queue.put_nowait(latest)
            task = self._tasks.get(key)
            if task is None or task.done():
                self._tasks[key] = asyncio.create_task(
                    self._run_camera(camera_id, quality), name=f"bore-camera-{camera_id}-{quality}"
                )
            return queue

    def unsubscribe(self, camera_id: str, quality: str, queue: asyncio.Queue):
        key = (camera_id, quality)
        subscribers = self._subscribers.get(key)
        if not subscribers:
            return
        subscribers.discard(queue)
        if subscribers or self._stopping:
            return
        timer = self._idle_timers.get(key)
        if timer and not timer.done():
            return
        self._idle_timers[key] = asyncio.create_task(
            self._stop_if_idle(key), name=f"bore-camera-idle-{camera_id}-{quality}"
        )

    async def _stop_if_idle(self, key: tuple[str, str]):
        camera_id, quality = key
        try:
            await asyncio.sleep(self.idle_timeout)
            async with self._lock:
                if self._stopping or self._subscribers.get(key):
                    return
                task = self._tasks.pop(key, None)
                self._latest.pop(key, None)
                if task and not task.done():
                    task.cancel()
                    await asyncio.gather(task, return_exceptions=True)
                logger.info("Stopped idle camera stream %s (%s)", camera_id, quality)
        except asyncio.CancelledError:
            return
        finally:
            current = asyncio.current_task()
            if self._idle_timers.get(key) is current:
                self._idle_timers.pop(key, None)

    async def _run_camera(self, camera_id: str, quality: str = "low"):
        key = (camera_id, quality)
        while not self._stopping:
            process = None
            slot_held = False
            try:
                # Limit simultaneous RTSP starts; snapshots cover the wall while streams connect.
                await self._start_slots.acquire()
                slot_held = True
                args = live_stream_args(camera_id, quality)
                process = await asyncio.create_subprocess_exec(
                    *args,
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.DEVNULL,
                )
                buffer = bytearray()
                while True:
                    try:
                        chunk = await asyncio.wait_for(process.stdout.read(65536), timeout=20.0)
                    except asyncio.TimeoutError as error:
                        raise RuntimeError("camera stream stalled waiting for frames") from error
                    if not chunk:
                        break
                    buffer.extend(chunk)
                    while True:
                        start = buffer.find(b"\xff\xd8")
                        if start < 0:
                            if len(buffer) > 1:
                                del buffer[:-1]
                            break
                        end = buffer.find(b"\xff\xd9", start + 2)
                        if end < 0:
                            if start > 0:
                                del buffer[:start]
                            break
                        frame = bytes(buffer[start:end + 2])
                        del buffer[:end + 2]
                        if slot_held:
                            self._start_slots.release()
                            slot_held = False
                        self._latest[key] = frame
                        for queue in list(self._subscribers.get(key, ())):
                            if queue.full():
                                try:
                                    queue.get_nowait()
                                except asyncio.QueueEmpty:
                                    pass
                            try:
                                queue.put_nowait(frame)
                            except asyncio.QueueFull:
                                pass
            except asyncio.CancelledError:
                raise
            except Exception as error:
                logger.warning("Camera stream %s (%s) stopped: %s", camera_id, quality, error)
            finally:
                if slot_held:
                    self._start_slots.release()
                if process is not None and process.returncode is None:
                    process.terminate()
                    try:
                        await asyncio.wait_for(process.wait(), timeout=3)
                    except asyncio.TimeoutError:
                        process.kill()
                        await process.wait()
            if self._stopping:
                break
            await asyncio.sleep(2)
