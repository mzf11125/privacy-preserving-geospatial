#!/usr/bin/env bash
# Reproducible Word conversion of paper/main-anon.tex.
# Run from anywhere: bash paper/make-docx.sh
# Input of truth: main-anon.tex, refs-B.bib, figures/*.pdf. No .tex source is edited.
set -euo pipefail
cd "$(dirname "$0")"

# ---------------------------------------------------------------------------
# 0. Self-contained CSL copied from the owner's Zotero style library.
# ---------------------------------------------------------------------------
if [ ! -f ieee.csl ]; then
  cp /home/zidan/Zotero/styles/ieee.csl ieee.csl
fi

# ---------------------------------------------------------------------------
# 1. LaTeX aux gives the numbers LaTeX assigned to figures and tables.
#    Build in a temp dir so the tracked main-anon.pdf is never rewritten.
# ---------------------------------------------------------------------------
if [ ! -f main-anon.aux ]; then
  AUXBUILD=$(mktemp -d)
  cp main-anon.tex refs-B.bib "$AUXBUILD/"
  cp -r figures "$AUXBUILD/"
  (
    cd "$AUXBUILD"
    pdflatex -interaction=nonstopmode -halt-on-error main-anon.tex >/dev/null
    bibtex main-anon >/dev/null
    pdflatex -interaction=nonstopmode -halt-on-error main-anon.tex >/dev/null
    pdflatex -interaction=nonstopmode -halt-on-error main-anon.tex >/dev/null
  )
  cp "$AUXBUILD/main-anon.aux" main-anon.aux
  rm -rf "$AUXBUILD"
fi

# ---------------------------------------------------------------------------
# 2. Render the two figures at 300 dpi. Fig. 1 is the TikZ architecture, so it
#    is cropped out of page 3 of main-anon.pdf with boxes measured from that
#    page. The crop contains the drawing only, never the caption or adjacent
#    text. Fig. 2 is rendered straight from its own PDF.
# ---------------------------------------------------------------------------
FIGTMP=$(mktemp -d)
pdftoppm -r 300 -f 3 -l 3 -png -singlefile main-anon.pdf "$FIGTMP/p3" 2>/dev/null
pdftoppm -r 300 -png -singlefile figures/fig-geomap.pdf "$FIGTMP/geomap" 2>/dev/null

magick "$FIGTMP/p3.png" -crop 2170x785+195+190 +repage \
  -units PixelsPerInch -density 300 figures/fig-arch.png
magick "$FIGTMP/geomap.png" -fuzz 3% -trim +repage \
  -units PixelsPerInch -density 300 figures/fig-geomap.png
rm -rf "$FIGTMP"

# ---------------------------------------------------------------------------
# 3. Build reference.docx: pandoc default restyled to Times New Roman 10 pt
#    with compact IEEE-like heading and caption styles.
# ---------------------------------------------------------------------------
REFTMP=$(mktemp -d)
pandoc -o "$REFTMP/base.docx" --print-default-data-file reference.docx
python3 - "$REFTMP/base.docx" reference.docx <<'PY'
import re, sys, zipfile

src, dst = sys.argv[1], sys.argv[2]

def style(sid, name, sz=20, bold=False, italic=False, smallcaps=False, center=False, default=False):
    rpr = ('<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" '
           'w:eastAsia="Times New Roman" w:cs="Times New Roman"/>'
           f'<w:sz w:val="{sz}"/><w:szCs w:val="{sz}"/>')
    if bold:
        rpr += '<w:b/><w:bCs/>'
    if italic:
        rpr += '<w:i/><w:iCs/>'
    if smallcaps:
        rpr += '<w:smallCaps/>'
    ppr = '<w:pPr><w:jc w:val="center"/></w:pPr>' if center else ''
    d = ' w:default="1"' if default else ''
    return (f'<w:style w:type="paragraph"{d} w:styleId="{sid}">'
            f'<w:name w:val="{name}"/><w:qFormat/>{ppr}<w:rPr>{rpr}</w:rPr></w:style>')

overrides = {
    'Normal': style('Normal', 'Normal', default=True),
    'BodyText': style('BodyText', 'Body Text'),
    'FirstParagraph': style('FirstParagraph', 'First Paragraph'),
    'Compact': style('Compact', 'Compact'),
    'Title': style('Title', 'Title', bold=True, center=True),
    'Author': style('Author', 'Author', center=True),
    'AbstractTitle': style('AbstractTitle', 'Abstract Title', bold=True, center=True),
    'Abstract': style('Abstract', 'Abstract'),
    'Bibliography': style('Bibliography', 'Bibliography'),
    'Heading1': style('Heading1', 'heading 1', bold=True, center=True),
    'Heading2': style('Heading2', 'heading 2', bold=True, italic=True),
    'Heading3': style('Heading3', 'heading 3', bold=True),
    'Caption': style('Caption', 'caption', sz=16, center=True),
    'TableCaption': style('TableCaption', 'Table Caption', sz=16, center=True),
    'FootnoteText': style('FootnoteText', 'footnote text', sz=16),
    'FootnoteBlockText': style('FootnoteBlockText', 'Footnote Block Text', sz=16),
    'Table': style('Table', 'Table', sz=16),
}

with zipfile.ZipFile(src) as zin:
    items = {n: zin.read(n) for n in zin.namelist()}

s = items['word/styles.xml'].decode('utf-8')
m = re.search(r'<w:docDefaults>.*?</w:docDefaults>', s, re.S)
defaults = m.group(0)
new_defaults = defaults.replace(
    '<w:rFonts w:asciiTheme="minorHAnsi" w:eastAsiaTheme="minorHAnsi" '
    'w:hAnsiTheme="minorHAnsi" w:cstheme="minorBidi" />',
    '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" '
    'w:eastAsia="Times New Roman" w:cs="Times New Roman"/>')
new_defaults = new_defaults.replace('<w:sz w:val="24" />', '<w:sz w:val="20" />')
new_defaults = new_defaults.replace('<w:szCs w:val="24" />', '<w:szCs w:val="20" />')
s = s.replace(defaults, new_defaults)

for sid, xml in overrides.items():
    s, n = re.subn(r'<w:style [^>]*w:styleId="' + re.escape(sid) + r'".*?</w:style>',
                   lambda _m, x=xml: x, s, count=1, flags=re.S)
    if n == 0:
        s = s.replace('</w:styles>', xml + '</w:styles>')
items['word/styles.xml'] = s.encode('utf-8')

with zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED) as zout:
    for name, data in items.items():
        zout.writestr(name, data)
PY
rm -rf "$REFTMP"

# ---------------------------------------------------------------------------
# 4. Preprocess a temp copy of main-anon.tex. No source .tex is edited.
# ---------------------------------------------------------------------------
TMPTEX=$(mktemp /tmp/main-anon-docx-XXXXXX.tex)
python3 - main-anon.tex main-anon.aux "$TMPTEX" <<'PY'
import re, sys

src, auxfile, dst = sys.argv[1], sys.argv[2], sys.argv[3]
t = open(src, encoding='utf-8').read()
aux = open(auxfile, encoding='utf-8').read()

labels = {}
for lab, num in re.findall(r'\\newlabel\{([^}]+)\}\{\{([^}]+)\}', aux):
    # IEEEtran writes subsection labels as \mbox {II-F}; unwrap it so no raw
    # brace reaches pandoc.
    labels[lab] = re.sub(r'^\\mbox\s*\{(.*)$', r'\1', num)

title = re.search(r'\\title\{([^}]*)\}', t)
title = title.group(1) if title else ''
# The anonymous copy carries a fixed author string, not the LaTeX author block.
author = 'Anonymous Author(s)'

body = t.split('\\begin{document}', 1)[1].split('\\end{document}', 1)[0]
body = re.sub(r'^\\title\{[^\n]*\}\n?', '', body, flags=re.M)
body = re.sub(r'^\\author\{[^\n]*\}\n?', '', body, flags=re.M)
body = re.sub(r'^\\maketitle\s*\n?', '', body, flags=re.M)
body = re.sub(r'^\\bstctlcite\{[^\n]*\}\n?', '', body, flags=re.M)

# IEEEtran visible labels.
body = body.replace('\\begin{abstract}\n', 'Abstract---')
body = body.replace('\\end{abstract}', '')
body = body.replace('\\begin{IEEEkeywords}\n', 'Index Terms---')
body = body.replace('\\end{IEEEkeywords}', '')

# Cross references use the numbers LaTeX assigned, read from the aux.
def eqref(m):
    return '(' + labels.get(m.group(1), '') + ')'
def ref(m):
    return labels.get(m.group(1), '')
body = re.sub(r'\\eqref\{([^}]+)\}', eqref, body)
body = re.sub(r'\\ref\{([^}]+)\}', ref, body)

# Section and subsection headings carry the visible IEEE numbering.
romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']
secno = 0
subno = 0
out_lines = []
for line in body.split('\n'):
    ms = re.match(r'^\\section\{([^}]*)\}', line)
    if ms:
        secno += 1
        subno = 0
        line = line.replace('\\section{' + ms.group(1) + '}',
                            '\\section{' + romans[secno - 1] + '. ' + ms.group(1) + '}', 1)
    else:
        me = re.match(r'^\\subsection\{([^}]*)\}', line)
        if me:
            subno += 1
            line = line.replace('\\subsection{' + me.group(1) + '}',
                                '\\subsection{' + chr(64 + subno) + '. ' + me.group(1) + '}', 1)
    out_lines.append(line)
body = '\n'.join(out_lines)

# Figures: the TikZ input becomes the cropped 300 dpi PNG. The geomap PDF
# becomes its own 300 dpi PNG. Captions keep the visible Fig. number.
def figure_sub(m):
    block = m.group(0)
    lab = re.search(r'\\label\{([^}]+)\}', block)
    lab = lab.group(1) if lab else ''
    cap = re.search(r'\\caption\{([^}]*)\}', block)
    cap = cap.group(1) if cap else ''
    if 'fig:arch' in block:
        img, wide = 'figures/fig-arch.png', True
    elif 'fig:geomap' in block:
        img, wide = 'figures/fig-geomap.png', False
    else:
        return block
    num = labels.get(lab, '')
    width = r'\textwidth' if wide else r'\columnwidth'
    return ('\\begin{figure}[tb]\n\\centering\n'
            + '\\includegraphics[width=' + width + ']{' + img + '}\n'
            + '\\caption{Fig. ' + num + '. ' + cap + '}\n'
            + '\\label{' + lab + '}\n\\end{figure}')

body = re.sub(r'\\begin\{figure\*?\}(?:\[[^\]]*\])?.*?\\end\{figure\*?\}',
              figure_sub, body, flags=re.S)

# Tables: plain tabular, booktabs rules, and the visible TABLE roman numeral.
def table_sub(m):
    block = m.group(0)
    lab = re.search(r'\\label\{([^}]+)\}', block)
    lab = lab.group(1) if lab else ''
    cap = re.search(r'\\caption\{([^}]*)\}', block)
    cap = cap.group(1) if cap else ''
    num = labels.get(lab, '')
    block = re.sub(r'\\caption\{[^}]*\}',
                   lambda _m: '\\caption{TABLE ' + num + ' ' + cap + '}', block, count=1)
    block = block.replace(r'>{\raggedright\arraybackslash}p{', r'p{')
    block = block.replace('\\end{tabular*}', '\\end{tabular}')
    block = re.sub(r'\\(toprule|midrule|bottomrule)', r'\\hline', block)
    return block

body = re.sub(r'\\begin\{table\}(?:\[[^\]]*\])?.*?\\end\{table\}',
              table_sub, body, flags=re.S)

# Inline math ($C$, $R$) converts to native Word equations by pandoc.
out = ('\\documentclass{article}\n'
       '\\title{' + title + '}\n'
       '\\author{' + author + '}\n'
       '\\begin{document}\n' + body + '\n\\end{document}\n')
open(dst, 'w', encoding='utf-8').write(out)
PY

# ---------------------------------------------------------------------------
# 5. Convert with citeproc and the IEEE CSL, then anonymize core properties.
# ---------------------------------------------------------------------------
pandoc "$TMPTEX" -f latex -t docx --standalone \
  --citeproc --bibliography=refs-B.bib --csl=ieee.csl \
  --reference-doc=reference.docx \
  -o main-anon.docx
rm -f "$TMPTEX"

python3 - main-anon.docx <<'PY'
import re, sys, zipfile
docx = sys.argv[1]
with zipfile.ZipFile(docx) as z:
    items = {n: z.read(n) for n in z.namelist()}

# IEEEtran compresses three or more consecutive citations to [a]–[c].
# CSL emits [a], [b], [c], so collapse those runs in the Word text runs.
def collapse(text):
    def repl(cm):
        nums = [int(x) for x in re.findall(r'\[(\d+)\]', cm.group(0))]
        groups = []
        for n in nums:
            if groups and n == groups[-1][-1] + 1:
                groups[-1].append(n)
            else:
                groups.append([n])
        parts = []
        for g in groups:
            if len(g) >= 3:
                parts.append('[' + str(g[0]) + ']\u2013[' + str(g[-1]) + ']')
            else:
                parts.extend('[' + str(n) + ']' for n in g)
        return ', '.join(parts)
    return re.sub(r'\[(\d+)\](?:, \[(\d+)\])+', repl, text)

d = items['word/document.xml'].decode('utf-8')
d = re.sub(r'(<w:t[^>]*>)([^<]*)(</w:t>)',
           lambda m: m.group(1) + collapse(m.group(2)) + m.group(3),
           d)
items['word/document.xml'] = d.encode('utf-8')

c = items['docProps/core.xml'].decode('utf-8')
c = re.sub(r'(<dc:creator>).*?(</dc:creator>)', r'\1Anonymous\2', c, flags=re.S)
c = re.sub(r'(<cp:lastModifiedBy>).*?(</cp:lastModifiedBy>)', r'\1Anonymous\2', c, flags=re.S)
if '<cp:lastModifiedBy>' not in c:
    c = c.replace('</cp:coreProperties>',
                  '<cp:lastModifiedBy>Anonymous</cp:lastModifiedBy></cp:coreProperties>')
items['docProps/core.xml'] = c.encode('utf-8')
with zipfile.ZipFile(docx, 'w', zipfile.ZIP_DEFLATED) as z:
    for n, data in items.items():
        z.writestr(n, data)
PY

echo "wrote main-anon.docx"
