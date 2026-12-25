"""``scripts/dev-server.py`` that also answers to the emulator's name for the laptop, 10.0.2.2.

dev-server.py drops every ``REFRAME_*`` variable, so the allowed names are added here.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

path = Path(__file__).resolve().parents[2] / "scripts" / "dev-server.py"
spec = importlib.util.spec_from_file_location("dev_server", path)
assert spec is not None
assert spec.loader is not None
dev_server = importlib.util.module_from_spec(spec)
sys.modules["dev_server"] = dev_server
spec.loader.exec_module(dev_server)

prepare = dev_server._prepare


def with_names(*args, **kwargs):
    command, env, folders, token = prepare(*args, **kwargs)
    env["REFRAME_ALLOWED_HOSTS"] = '["10.0.2.2", "127.0.0.1", "localhost"]'
    return command, env, folders, token


dev_server._prepare = with_names
sys.exit(dev_server.main())
