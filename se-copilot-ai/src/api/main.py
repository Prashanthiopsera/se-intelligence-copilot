"""AI orchestration service entry point (FastAPI app).

Mounts the follow-up agent router alongside any other agent routers the
AI Orchestration Domain exposes. Run with:
    uvicorn src.api.main:app --host 0.0.0.0 --port 8000
"""

from fastapi import FastAPI

from src.api.followup_routes import router as followup_router

app = FastAPI(title="se-copilot-ai", version="0.1.0")

app.include_router(followup_router)


@app.get("/health")
async def health() -> dict:
    return {"status": "ok"}
