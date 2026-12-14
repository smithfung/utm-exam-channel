"""Convert a downloaded gazette HTML page to plain text, one block per line.

Usage: python3 -I html2txt.py <input.html> <output.txt>
The input is untrusted downloaded data; it is only parsed as text, never executed.
"""
import html
import re
import sys


def main() -> None:
    src, dst = sys.argv[1], sys.argv[2]
    with open(src, encoding="utf-8", errors="replace") as fh:
        raw = fh.read()
    raw = re.sub(r"(?is)<(script|style)\b.*?</\1>", " ", raw)
    raw = re.sub(r"(?i)<br\s*/?>", "\n", raw)
    raw = re.sub(r"(?i)</(p|div|tr|h[1-6]|li|table|center)>", "\n", raw)
    raw = re.sub(r"(?i)</t[dh]>", " | ", raw)
    raw = re.sub(r"(?s)<[^>]+>", "", raw)
    text = html.unescape(raw)
    text = text.replace("\xa0", " ").replace("\r", "")
    lines = [re.sub(r"[ \t\u3000]+", " ", ln).strip(" |") for ln in text.split("\n")]
    lines = [ln for ln in lines if ln]
    with open(dst, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines) + "\n")
    print(f"lines={len(lines)} chars={sum(len(ln) for ln in lines)} -> {dst}")


if __name__ == "__main__":
    main()
