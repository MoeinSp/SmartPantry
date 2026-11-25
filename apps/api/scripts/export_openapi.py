"""Write the API's OpenAPI document to a file (default: stdout).

The mobile app generates its TypeScript types from this file, so the
contract lives in one place: the FastAPI response models.
"""

import json
import sys
from pathlib import Path

from app.main import create_app


def main() -> None:
    spec = create_app(repository="memory").openapi()
    text = json.dumps(spec, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    if len(sys.argv) > 1:
        Path(sys.argv[1]).write_text(text, encoding="utf-8")
    else:
        sys.stdout.write(text)


if __name__ == "__main__":
    main()
