"""Pydantic schemas for every LLM reply. Each task validates its JSON against one of these.

Later phases add their schemas here (strategy specs, parsed disruptions, alert text, ...).
"""

from pydantic import BaseModel


class SmokeTestReply(BaseModel):
    ok: bool
    echo: str
