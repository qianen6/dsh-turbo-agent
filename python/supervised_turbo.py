"""Run TurboAgent on loopback and exit when the owning Harness process exits."""

from __future__ import annotations

import argparse
import ctypes
from ctypes import wintypes
import os
import sys
import threading
import time

import uvicorn

from dsh_backend import DshProxyServer


def _configure_stdio_utf8(streams=None) -> None:
    """Keep Unicode model/log text from crashing a Windows GBK pipe."""
    targets = (sys.stdout, sys.stderr) if streams is None else streams
    for stream in targets:
        reconfigure = getattr(stream, "reconfigure", None)
        if callable(reconfigure):
            reconfigure(encoding="utf-8", errors="backslashreplace")


def _watch_parent_windows(parent_pid: int) -> None:
    synchronize = 0x00100000
    infinite = 0xFFFFFFFF
    kernel32 = ctypes.windll.kernel32
    kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel32.OpenProcess.restype = wintypes.HANDLE
    kernel32.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    kernel32.WaitForSingleObject.restype = wintypes.DWORD
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel32.CloseHandle.restype = wintypes.BOOL
    handle = kernel32.OpenProcess(synchronize, False, parent_pid)
    if not handle:
        os._exit(0)
    try:
        kernel32.WaitForSingleObject(handle, infinite)
    finally:
        kernel32.CloseHandle(handle)
    os._exit(0)


def _watch_parent_posix(parent_pid: int) -> None:
    while True:
        try:
            os.kill(parent_pid, 0)
        except OSError:
            os._exit(0)
        time.sleep(1)


def _watch_parent(parent_pid: int) -> None:
    target = _watch_parent_windows if os.name == "nt" else _watch_parent_posix
    threading.Thread(target=target, args=(parent_pid,), daemon=True).start()


def main() -> None:
    _configure_stdio_utf8()
    parser = argparse.ArgumentParser()
    parser.add_argument("--parent-pid", required=True, type=int)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", required=True, type=int)
    parser.add_argument("--work-dir", required=True)
    args = parser.parse_args()

    if args.host != "127.0.0.1":
        raise SystemExit("TurboAgent Harness plugin only permits 127.0.0.1")
    os.chdir(os.path.abspath(args.work_dir))
    _watch_parent(args.parent_pid)
    launcher_pid = os.getppid()
    if launcher_pid != args.parent_pid:
        # Windows venv uses a small launcher process in front of the base
        # interpreter. Watching both lets a config-only proxy restart terminate
        # the real server without stopping the Harness parent.
        _watch_parent(launcher_pid)

    server = DshProxyServer()
    uvicorn.run(
        server.app,
        host=args.host,
        port=args.port,
        log_level="warning",
        access_log=False,
    )


if __name__ == "__main__":
    main()
