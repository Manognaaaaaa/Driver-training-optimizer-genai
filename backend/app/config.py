"""Application settings, read from backend/.env (see .env.example)."""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # Core
    DATABASE_URL: str = "sqlite:///./training.db"
    # Comma-separated origins allowed to call the API (the Vercel domain when deployed)
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"
    SIM_YEAR: int = 2026
    SEED: int = 42

    # LLM providers
    GROQ_API_KEY: str = ""
    GROQ_BASE_URL: str = "https://api.groq.com/openai/v1"
    GEMINI_API_KEY: str = ""
    GEMINI_BASE_URL: str = "https://generativelanguage.googleapis.com/v1beta/openai/"
    GEMINI_MODEL: str = "gemini-flash-lite-latest"
    OLLAMA_BASE_URL: str = "http://localhost:11434/v1"
    OLLAMA_MODEL: str = "qwen2.5:7b"
    PROVIDER_ORDER: str = "groq,gemini,ollama"

    # Models per task
    STRATEGIST_MODEL: str = "openai/gpt-oss-120b"
    SYNTH_MODEL: str = "openai/gpt-oss-120b"
    PARSER_MODEL: str = "openai/gpt-oss-20b"
    EXPLAINER_MODEL: str = "openai/gpt-oss-20b"
    REMINDER_MODEL: str = "openai/gpt-oss-20b"
    REVIEWER_MODEL: str = "openai/gpt-oss-20b"
    REVIEWER_ENABLED: bool = False

    # LLM behaviour and limits
    LLM_TIMEOUT_SECONDS: int = 60
    LLM_CACHE_ENABLED: bool = True
    LLM_DEMO_MODE: bool = False
    GROQ_TPM_LIMIT: int = 8000
    GROQ_TPD_LIMIT: int = 200000
    GEMINI_TPM_LIMIT: int = 0  # 0 = no limit
    GEMINI_TPD_LIMIT: int = 0  # 0 = no limit

    # Google Calendar
    GOOGLE_SERVICE_ACCOUNT_FILE: str = "credentials/service_account.json"
    GOOGLE_CALENDAR_ID: str = ""
    CALENDAR_SYNC_ENABLED: bool = False

    # Planner
    PLANNER_HORIZON_DAYS: int = 42
    PLANNER_MIN_LEAD_HOURS: int = 48
    SOLVER_TIME_LIMIT_SECONDS: float = 3     # CP-SAT deterministic time per spec (a work budget, repeatable)
    SOLVER_WALL_LIMIT_SECONDS: float = 15    # wall-clock safety net per spec; should never be the one that stops
    SOLVER_GAP_LIMIT: float = 0.005          # stop once within 0.5% of the proven best objective
    SOLVER_THREADS: int = 8                  # specs of one round searched at the same time
    REPLAN_APPROVED_ALERTS: bool = True   # reopen an approved alert that is still behind (rules.REPLAN_*)

    @property
    def provider_list(self) -> list[str]:
        return [p.strip().lower() for p in self.PROVIDER_ORDER.split(",") if p.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
