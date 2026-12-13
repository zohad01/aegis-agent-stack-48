"""Aegis MCP server: other agents verify payments through the same engine.
Tools: analyze_payment, start_verification, answer_challenge, get_evidence, run_benchmark.
Run: python mcp_server.py  (stdio MCP transport)"""
import json, sys
sys.path.insert(0, ".")
from main import _analyze_text, benchmark, engine, registered

TOOLS = [
    {"name": "analyze_payment", "description": "Extract and risk-score a payment instruction from text; it starts HELD."},
    {"name": "start_verification", "description": "Start the challenge ladder for a held instruction."},
    {"name": "answer_challenge", "description": "Answer the current verification challenge."},
    {"name": "get_evidence", "description": "Hash-chained evidence log and chain validity."},
    {"name": "run_benchmark", "description": "Run the 12-case fraud benchmark and return accuracy."},
]

def call_tool(name, args):
    if name == "analyze_payment":
        sid, ins, risk = _analyze_text(args.get("text", ""))
        if ins is None: return {"instruction": None}
        rd = risk.model_dump()
        if rd["instruction_id"] not in registered:
            registered.add(rd["instruction_id"]); engine.register(rd)
        return {"instruction": ins.model_dump(), "risk": rd, "status": "HELD"}
    if name == "start_verification": return engine.start_verification(args["instruction_id"])
    if name == "answer_challenge": return engine.answer(args["challenge_id"], args.get("answer", ""))
    if name == "get_evidence": return {"entries": engine.evidence_entries(), "chain_valid": engine.evidence.verify()}
    if name == "run_benchmark": return benchmark()
    return {"error": f"unknown tool {name}"}

if __name__ == "__main__":
    for line in sys.stdin:
        req = json.loads(line)
        if req.get("method") == "tools/list":
            print(json.dumps({"tools": TOOLS}), flush=True)
        elif req.get("method") == "tools/call":
            p = req.get("params", {})
            print(json.dumps({"result": call_tool(p.get("name"), p.get("arguments", {}))}, default=str), flush=True)
