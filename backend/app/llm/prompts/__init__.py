"""Versioned prompt files: app/llm/prompts/<task>_v<N>.txt.

Bump N whenever a prompt changes, and pass the same value as LLMRequest.prompt_version.
"""

from pathlib import Path
from string import Formatter

PROMPTS_DIR = Path(__file__).resolve().parent


class PromptError(Exception):
    pass


def prompt_version(task: str, version: int | str) -> str:
    return f"{task}_v{version}"


def load_prompt(task: str, version: int | str, **values: object) -> str:
    """Read prompts/{task}_v{version}.txt and fill its {placeholders} with str.format."""
    path = PROMPTS_DIR / f"{prompt_version(task, version)}.txt"
    if not path.is_file():
        raise PromptError(f"Prompt file not found: {path.name}")
    template = path.read_text(encoding="utf-8")

    needed = {field for _, field, _, _ in Formatter().parse(template) if field}
    missing = sorted(needed - values.keys())
    if missing:
        raise PromptError(f"Prompt {path.name} needs values for: {', '.join(missing)}")
    return template.format(**values)
