"""Refresh public postings on the owner-only JobAssistant Site. Token via stdin only."""
import concurrent.futures
import json
import subprocess
import sys
import time

BASE = "https://jobassistant-desk.sheerring33.chatgpt.site/api/feed"


def fetch(token, batch=None):
    url = BASE + ("?summary=1" if batch is None else "?batch=" + str(batch))
    args = ["curl", "-fsS", "--max-time", "95", "--header", "@-"]
    if batch is not None:
        args += ["-X", "POST", "-H", "X-JA-Refresh: boards"]
    # Never follow a redirect with the private gateway credential.
    result = subprocess.run(args + [url], capture_output=True, text=True,
                            input="OAI-Sites-Authorization: Bearer " + token + "\n")
    if result.returncode:
        raise RuntimeError("refresh request failed " + str(result.returncode))
    return json.loads(result.stdout)


def run(token):
    baseline = fetch(token)
    count = baseline["batches"]
    if not 1 <= count <= 120:
        raise ValueError("unexpected directory size")

    def refresh(i):
        for attempt in range(2):
            try:
                result = fetch(token, i)["results"]
                return {"batch": i, "sources": len(result),
                        "updated": sum(1 for r in result if r["ok"] and not r.get("kept"))}
            except (RuntimeError, KeyError, ValueError):
                if not attempt:
                    time.sleep(3)
        return {"batch": i, "failed": True}

    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        results = list(pool.map(refresh, range(count)))
    summary = fetch(token)
    summary["failedBatches"] = [r["batch"] for r in results if r.get("failed")]
    summary["updatedThisRun"] = sum(r.get("updated", 0) for r in results)
    print(json.dumps(summary, ensure_ascii=False))
    if summary["failedBatches"] or not summary["ok"]:
        sys.exit(1)


if __name__ == "__main__":
    import termios
    if sys.stdin.isatty():
        config = termios.tcgetattr(0)
        config[3] &= ~termios.ECHO
        termios.tcsetattr(0, termios.TCSANOW, config)
    print("Ready for private site access", flush=True)
    key = sys.stdin.readline().strip()
    if not key or "\r" in key:
        raise ValueError("site service access required")
    run(key)
