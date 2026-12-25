import unittest
from unittest.mock import patch
import httpx
from fastapi import HTTPException
from ai.app import completions, Request, Message, generation_schema

class BridgeTests(unittest.IsolatedAsyncioTestCase):
    def test_generation_schema_avoids_large_grammar_bounds(self):
        schema = generation_schema()
        self.assertNotIn("maxLength", str(schema))
        self.assertIn("claims", schema["properties"])

    async def test_bridge_preserves_usage_and_constrains_generation(self):
        captured = {}
        class Client:
            async def __aenter__(self): return self
            async def __aexit__(self, *args): pass
            async def post(self, url, json):
                captured.update(json)
                return httpx.Response(200, request=httpx.Request("POST", url), json={
                    "message": {"role": "assistant", "content": '{"claims":[]}'},
                    "prompt_eval_count": 20, "eval_count": 5})
        with patch("ai.app.httpx.AsyncClient", return_value=Client()):
            result = await completions(Request(model="local", messages=[Message(role="user", content="synthetic")]))
        self.assertEqual(result["usage"]["prompt_tokens"], 20)
        self.assertEqual(captured["options"]["num_predict"], 512)
        self.assertEqual(captured["format"]["type"], "object")

    async def test_rejects_unrelated_response_schema(self):
        with self.assertRaises(HTTPException) as error:
            await completions(Request(model="local", messages=[], response_format={"type": "json_object"}))
        self.assertEqual(error.exception.status_code, 422)

    async def test_failed_local_provider_returns_sanitized_error(self):
        class Client:
            async def __aenter__(self): return self
            async def __aexit__(self, *args): pass
            async def post(self, url, json):
                raise httpx.ConnectError("private details")
        with patch("ai.app.httpx.AsyncClient", return_value=Client()):
            with self.assertRaises(HTTPException) as error:
                await completions(Request(model="local", messages=[]))
        self.assertEqual(error.exception.status_code, 502)
        self.assertNotIn("private", error.exception.detail)
