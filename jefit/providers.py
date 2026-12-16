"""Server-side HTTP adapters. No paid request is made in demo mode."""
import json
import os
import time
import uuid
from decimal import Decimal, InvalidOperation
from urllib.error import HTTPError, URLError
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen


class ProviderError(Exception):
    pass


def request_json(url, key, payload=None, extra_headers=None):
    headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json", "Accept": "application/json", "User-Agent": "JefitSignalStudio/0.1"}
    headers.update(extra_headers or {})
    if not headers.get("Authorization"):
        headers.pop("Authorization", None)
    req = Request(url, data=json.dumps(payload).encode() if payload is not None else None, headers=headers)
    try:
        with urlopen(req, timeout=300) as response:
            return json.load(response)
    except HTTPError as exc:
        # Provider bodies can contain request data. Keep errors and credentials out of the UI/logs.
        raise ProviderError(f"{urlparse(url).hostname} returned HTTP {exc.code}. Check credentials, model access, balance and provider configuration.") from None
    except (URLError, TimeoutError, OSError):
        raise ProviderError(f"Could not reach {urlparse(url).hostname}. Check network access and try again.") from None
    except (ValueError, UnicodeError):
        raise ProviderError("Provider returned an invalid JSON response.") from None


class Runware:
    def __init__(self):
        self.key = os.getenv("RUNWARE_API_KEY", "")
        self.model = os.getenv("RUNWARE_TEXT_MODEL", "minimax:m3@0")
        self.calls = 0

    def agent(self, system, data):
        if not self.key:
            raise ProviderError("Set RUNWARE_API_KEY in .env to use the live agents.")
        # minimax on Runware ignores the system role, so the instructions travel in the user turn.
        messages = [{"role": "user", "content": system + "\n\nINPUT:\n" + json.dumps(data) + "\n\nReturn only the JSON object."}]
        # One bounded retry for malformed JSON, never an unbounded agent loop.
        for attempt in range(2):
            self.calls += 1
            response = request_json("https://api.runware.ai/v1/chat/completions", self.key, {
                "model": self.model, "messages": messages, "max_completion_tokens": 6500,
            })
            try:
                content = response["choices"][0]["message"]["content"].strip()
                if content.startswith("```"):
                    content = content.split("\n", 1)[1].rsplit("```", 1)[0]
                result = json.loads(content)
                if not isinstance(result, dict):
                    raise ValueError()
                return result
            except (KeyError, IndexError, AttributeError, TypeError, ValueError):
                if attempt:
                    raise ProviderError("Runware agent did not return a JSON object after two attempts.") from None
                messages.append({"role": "user", "content": "Return only a valid JSON object matching the requested schema. No Markdown."})

class Glasser:
    BASE = "https://api.glasser.ai"

    def __init__(self):
        self.key = os.getenv("GLASSER_API_KEY", "")
        self.receipts = []

    def search(self, platform, query):
        if not self.key:
            raise ProviderError("Set GLASSER_API_KEY in .env to retrieve live conversations.")
        try:
            cap = Decimal(os.getenv("GLASSER_MAX_CHARGE_USD", "0.05"))
            if not cap.is_finite() or cap <= 0 or cap > 1:
                raise ValueError()
        except (InvalidOperation, ValueError):
            raise ProviderError("GLASSER_MAX_CHARGE_USD must be a decimal greater than 0 and at most 1.") from None
        result = request_json(self.BASE + "/v1/solutions/gtm/social_research", self.key, {
            "platform": platform, "mode": "search", "query": query, "limit": 10,
            "max_charge_usd": str(cap),
        }, {"Idempotency-Key": str(uuid.uuid4())})
        # Poll the same lookup; do not submit another chargeable execution.
        for _ in range(12):
            if result.get("result_status") != "pending" and result.get("status") not in ("QUEUED", "RUNNING"):
                break
            result_url = urljoin(self.BASE, result.get("result_url") or "")
            parsed = urlparse(result_url)
            if parsed.scheme != "https" or parsed.netloc != "api.glasser.ai" or parsed.path != "/v1/solutions/gtm/social_research/result":
                raise ProviderError("Glasser returned no supported result URL for the pending lookup.")
            time.sleep(1)
            result = request_json(result_url, self.key)
        self.receipts.append({"platform": platform, "run_url": result.get("run_url"), "charge_usd": result.get("charge_usd"), "status": result.get("status")})
        provider = result.get("provider_response") or {}
        if result.get("status") != "COMPLETED" or result.get("result_status") not in ("success", "no_result") or provider.get("error") or (provider.get("http_status") and not 200 <= provider["http_status"] < 300):
            raise ProviderError(f"Glasser {platform} lookup did not return a usable result. Review its Run in Glasser before retrying.")
        return (result.get("output") or {}).get("items", [])
