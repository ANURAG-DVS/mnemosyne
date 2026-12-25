"""Optional loopback Ollama bridge. No project data is sent to external hosts."""
import json
from pathlib import Path
import httpx
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
from typing import Literal

def generation_schema():
    # Large string length bounds exceed llama.cpp grammar repetition limits.
    # The Java validator enforces the full storage schema after generation.
    schema = json.loads((Path(__file__).parent.parent / "schemas/claim.schema.json").read_text())
    def simplify(value):
        if isinstance(value, dict):
            return {k: simplify(v) for k, v in value.items() if k not in ("maxLength", "minLength")}
        if isinstance(value, list):
            return [simplify(v) for v in value]
        return value
    return simplify(schema)

app = FastAPI(title="Mnemosyne local inference bridge")
class Message(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str = Field(max_length=65536)
class Request(BaseModel):
    model: str = Field(min_length=1, max_length=128)
    messages: list[Message] = Field(max_length=32)
    temperature: float = Field(default=0, ge=0, le=2)
    response_format: dict = Field(default_factory=dict)
@app.post("/v1/chat/completions")
async def completions(req: Request):
    fmt = req.response_format
    if fmt and (fmt.get("type") != "json_schema" or fmt.get("json_schema", {}).get("schema") != json.loads((Path(__file__).parent.parent / "schemas/claim.schema.json").read_text())):
        raise HTTPException(422, "Expected the engineering claims schema")
    try:
        async with httpx.AsyncClient(timeout=25, follow_redirects=False) as client:
            r = await client.post("http://127.0.0.1:11434/api/chat", json={
                "model": req.model, "messages": [m.model_dump() for m in req.messages],
                "stream": False, "format": generation_schema(),
                "keep_alive": "2m",
                "options": {"temperature": req.temperature, "num_predict": 512, "num_ctx": 2048}})
            r.raise_for_status()
            data = r.json()
            claims = json.loads(data["message"]["content"])
            evidence = [m.content.removeprefix("Evidence:\n") for m in req.messages if m.role == "user"]
            if not isinstance(claims, dict) or set(claims) != {"claims"} or not isinstance(claims["claims"], list) or len(claims["claims"]) > 12:
                raise ValueError("Invalid claim envelope")
            for claim in claims["claims"]:
                if not isinstance(claim, dict) or set(claim) != {"summary", "detail", "category", "confidence", "quote"}:
                    raise ValueError("Invalid claim")
                quote = claim["quote"]
                if not isinstance(quote, str) or not quote.strip() or not any(quote in item for item in evidence):
                    raise ValueError("Unsupported quote")
            return {"choices": [{"message": data["message"]}],
                    "usage": {"prompt_tokens": data.get("prompt_eval_count", 0),
                              "completion_tokens": data.get("eval_count", 0)}}
    except (httpx.HTTPError, KeyError, ValueError):
        raise HTTPException(502, "Local inference unavailable")
