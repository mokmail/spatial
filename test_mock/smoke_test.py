import os
import time

import httpx

BFF_URL = os.environ.get("BFF_URL", "http://bff:8124")

# Wait for BFF to be ready
for _ in range(10):
    try:
        r = httpx.get(f"{BFF_URL}/api/health", timeout=2)
        if r.status_code == 200:
            break
    except Exception:
        pass
    time.sleep(1)
else:
    print("SMOKE FAIL: BFF never became ready")
    exit(1)

r = httpx.get(f"{BFF_URL}/api/health")
d = r.json()
assert d["ollama_reachable"] is True, "ollama not reachable"
assert d["gpu_enabled"] is False, "gpu should be disabled"

r = httpx.post(
    f"{BFF_URL}/api/run",
    json={"mode": "interactive", "question": "test", "model_tag": "gemma4:31b-cloud"},
)
assert r.json()["run_id"] == "test123", "run submit failed"

print("SMOKE PASS")