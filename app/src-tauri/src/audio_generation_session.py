"""Private line-protocol Qwen worker; retains one verified model until stdin closes."""
import argparse
import json
import runpy
import sys
from pathlib import Path

MARKER = "XTUDIO_AUDIO_SESSION "


def serve(root, variant):
    from qwen_tts import Qwen3TTSModel

    original = Qwen3TTSModel.from_pretrained
    cached = None
    active_request = {}

    def load(*args, **kwargs):
        nonlocal cached
        if cached is None:
            cached = original(*args, **kwargs)
            if hasattr(cached, "generate_custom_voice"):
                generate_custom_voice = cached.generate_custom_voice

                def generate_sample(*args, **kwargs):
                    # Full preset samples need more than the normal short-job budget.
                    # Keep this request-local so later ordinary jobs retain tested settings.
                    if active_request.get("maxNewTokens") is not None:
                        kwargs["max_new_tokens"] = min(1024, max(256, int(active_request["maxNewTokens"])))
                    return generate_custom_voice(*args, **kwargs)

                cached.generate_custom_voice = generate_sample
        return cached

    Qwen3TTSModel.from_pretrained = load
    worker = runpy.run_path(str(root / "audio_generation_runner.py"))
    for line in sys.stdin:
        ident = None
        try:
            message = json.loads(line)
            ident = message["id"]
            active_request.clear()
            active_request.update(message["request"])
            worker["generate"](root, variant, message["request"], Path(message["output"]))
            response = {"id": ident, "ok": True}
        except Exception as error:
            response = {"id": ident, "ok": False, "error": f"{type(error).__name__}: {error}"}
        print(MARKER + json.dumps(response), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("variant")
    args = parser.parse_args()
    if args.variant not in {"qwen_06", "qwen_17", "qwen_clone_06", "qwen_clone_17", "qwen_design"}:
        parser.error("Unsupported Qwen variant")
    serve(args.root, args.variant)
