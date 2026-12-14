#!/usr/bin/env bash
# Deterministically derive paper/main-anon.tex (double-blind copy) from paper/main.tex.
# Usage: paper/make-anon.sh [build]   ("build" also runs pdflatex/bibtex/pdflatex/pdflatex)
set -euo pipefail
cd "$(dirname "$0")"

python3 - <<'PY'
import re
src = open("main.tex", encoding="utf-8").read()
out = []
skip_contrib = False
for line in src.split("\n"):
    # author block: no name, affiliation or email
    if line.lstrip().startswith(r"\author{"):
        line = r"\author{\IEEEauthorblockN{Anonymous Author(s)}}"
    # replace Author Contributions body for double-blind review
    if re.match(r"\s*\\section\*\{Author Contributions\}", line):
        out.append(line)
        out.append("Withheld for double blind review.")
        skip_contrib = True
        continue
    if skip_contrib:
        if line.strip() == "":
            skip_contrib = False
            out.append(line)
        continue
    # drop acknowledgements / funding lines
    if re.match(r"\s*\\(section\*?|IEEEPARstart)?\{?\s*Acknowledg", line, re.I) or re.match(r"\s*\\thanks", line):
        continue
    out.append(line)
t = "\n".join(out)
# self-identifying repo / package names, URLs, and 0x hex addresses/hashes
t = re.sub(r"https?://github\.com/mzf11125[^\s}\\]*", "[anonymized repository]", t)
t = re.sub(r"0x[0-9a-fA-F]{8,}", "[redacted]", t)
t = t.replace("@geotrace/zk", "[anonymized package]")
t = re.sub(r"(?i)sawitai[-_ ]?geotrace|geotrace|thesis-paper|paperb|paper-b", "[anonymized]", t)
open("main-anon.tex", "w", encoding="utf-8").write(t)
PY

# fail if identifying strings survive in the generated source
if grep -n -i -E "zidan|fatonie|binus|mzf11125|sawitai|geotrace|thesis-paper|paperb|paper-b" main-anon.tex; then
  echo "make-anon: identifying string left in main-anon.tex" >&2; exit 1
fi
echo "wrote main-anon.tex"

if [ "${1:-}" = "build" ]; then
  pdflatex -interaction=nonstopmode -halt-on-error main-anon.tex >/dev/null
  bibtex main-anon >/dev/null
  pdflatex -interaction=nonstopmode -halt-on-error main-anon.tex >/dev/null
  pdflatex -interaction=nonstopmode -halt-on-error main-anon.tex >/dev/null
  if command -v pdftotext >/dev/null 2>&1; then
    if pdftotext main-anon.pdf - | grep -n -i -E "zidan|fatonie|binus|mzf11125|sawitai|geotrace|thesis-paper|paperb|paper-b"; then
      echo "make-anon: identifying string left in main-anon.pdf" >&2; exit 1
    fi
  fi
  echo "built main-anon.pdf"
fi
