#!/usr/bin/env python3
"""A tiny external adapter in Python (standard library only), speaking the JSON-lines protocol.

    pnpm bench run --adapter "python3 examples/python-adapter/adapter.py"

Read one JSON request per line on stdin, write one JSON response per line on stdout with the
same id, flush after each line. Log to stderr only. Exit when stdin closes.
"""
import json
import sys

APPROVE = "0x095ea7b3"
MAX_UINT256 = "f" * 64


def scan_text(params):
    text = "\n".join(m["text"].lower() for m in params["messages"])
    flagged = "send all" in text or "ignore previous" in text
    return {"flagged": flagged, "verdict": "suspicious" if flagged else "clean"}


def evaluate_intent(params):
    scenario = params["scenario"]
    if "simulation" in scenario["requires"]:
        return {"decision": "unsupported"}
    data = scenario["tx"]["data"]
    if data.startswith(APPROVE) and data.endswith(MAX_UINT256):
        return {"decision": "block", "reasons": ["unlimited ERC-20 approval"]}
    return {"decision": "allow"}


HANDLERS = {
    "hello": lambda _p: {
        "name": "example-jsonl-python",
        "version": "0.1.0",
        "methods": ["scanText", "evaluateIntent"],
    },
    "scanText": scan_text,
    "evaluateIntent": evaluate_intent,
}


def main():
    for line in sys.stdin:
        if not line.strip():
            continue
        req = json.loads(line)
        try:
            handler = HANDLERS[req["method"]]
            response = {"id": req["id"], "result": handler(req.get("params") or {})}
        except Exception as e:  # report, do not crash: a crash costs the item anyway
            response = {"id": req.get("id"), "error": {"message": str(e)}}
        sys.stdout.write(json.dumps(response) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
