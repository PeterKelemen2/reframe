"""A front end's use of the server that owns the queue of its data folder: finding it (or
starting one), its queue over the server's REST routes and event WebSocket, and its FFmpeg
builds. Needs the ``[cli]`` extra (``httpx``, ``websockets``); nothing else in the core imports
this package."""

from reframe.remote.owner import API_VERSION, NoOwner, Owner, find_owner
from reframe.remote.queue import OwnerStopping, RemoteError, RemotePower, RemoteQueue
from reframe.remote.tools import RemoteTools, connect_tools

__all__ = [
    "API_VERSION",
    "NoOwner",
    "Owner",
    "OwnerStopping",
    "RemoteError",
    "RemotePower",
    "RemoteQueue",
    "RemoteTools",
    "connect_tools",
    "find_owner",
]
