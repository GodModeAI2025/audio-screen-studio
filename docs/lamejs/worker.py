"""Extract or replace the standalone MP3 worker payload with a compatible build."""
import argparse
import base64
import gzip
import hashlib
import textwrap
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("action", choices=["extract", "replace"])
parser.add_argument("js", type=Path)
args = parser.parse_args()
html = Path(__file__).resolve().parents[2] / "index.html"
tag = '<script type="application/octet-stream" id="podEncoder">'
document = html.read_text(encoding="utf-8")
start = document.index(tag) + len(tag)
end = document.index("</script>", start)

if args.action == "extract":
    data = gzip.decompress(base64.b64decode(document[start:end]))
    with args.js.open("xb") as out:
        out.write(data)
else:
    data = args.js.read_bytes()
    encoded = base64.b64encode(gzip.compress(data, mtime=0)).decode("ascii")
    html.write_text(document[:start] + textwrap.fill(encoded, 120) + document[end:], encoding="utf-8")
print(hashlib.sha256(data).hexdigest())
