"""Build the white paper PDF from the web edition, so the two never drift apart.

    python3 tools/whitepaper_pdf.py            (or: npm run pdf)

Reads the <article id="doc"> in src/whitepaper.html and writes
site/assets/docs/TWAX-Protocol-White-Paper-v2.1.pdf. Edit the HTML, then re-run this.
Needs: pip install reportlab
"""
import html
import os
import re
import sys
from html.parser import HTMLParser

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (BaseDocTemplate, Frame, KeepTogether, ListFlowable, ListItem, NextPageTemplate,
                                PageBreak, PageTemplate, Paragraph, Spacer, Table, TableStyle)
from reportlab.platypus.flowables import Flowable

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'src', 'whitepaper.html')
OUT = os.path.join(ROOT, 'site', 'assets', 'docs', 'TWAX-Protocol-White-Paper-v2.1.pdf')
COIN = os.path.join(ROOT, 'site', 'assets', 'img', 'coin-512.png')
FONTS = os.path.join(ROOT, 'tools', 'pdf-fonts')

for name, file in [('Dela', 'Dela.ttf'), ('Man', 'Manrope-Regular.ttf'), ('ManB', 'Manrope-Bold.ttf'),
                   ('ManX', 'Manrope-ExtraBold.ttf'), ('Mono', 'JBMono.ttf'), ('DejaVu', 'DejaVuSans.ttf')]:
    pdfmetrics.registerFont(TTFont(name, os.path.join(FONTS, file)))
pdfmetrics.registerFontFamily('Man', normal='Man', bold='ManB', italic='Man', boldItalic='ManB')

INK = colors.HexColor('#0a0a0a')
BODY = colors.HexColor('#2b2b2b')
MUTED = colors.HexColor('#6b6b6b')
GOLD = colors.HexColor('#b8860b')      # dark enough to read on white
GOLD_LIGHT = colors.HexColor('#e9c46a')
RULE = colors.HexColor('#d9d9d9')
PANEL = colors.HexColor('#f3f3f3')

S = {
    'body': ParagraphStyle('body', fontName='Man', fontSize=10.2, leading=15.2, textColor=BODY, spaceAfter=7),
    'muted': ParagraphStyle('muted', fontName='Man', fontSize=9.6, leading=14.4, textColor=MUTED, spaceAfter=7),
    'h2': ParagraphStyle('h2', fontName='Dela', fontSize=17, leading=21, textColor=INK, spaceBefore=16, spaceAfter=8),
    'h3': ParagraphStyle('h3', fontName='ManX', fontSize=11.5, leading=15, textColor=INK, spaceBefore=8, spaceAfter=4),
    'kick': ParagraphStyle('kick', fontName='ManB', fontSize=10.5, leading=14, textColor=GOLD, spaceAfter=4),
    'sub': ParagraphStyle('sub', fontName='Man', fontSize=13, leading=18.5, textColor=INK, spaceAfter=10),
    'cell': ParagraphStyle('cell', fontName='Man', fontSize=8.9, leading=12.4, textColor=BODY),
    'th': ParagraphStyle('th', fontName='ManB', fontSize=8.9, leading=12.4, textColor=INK),
    'callout': ParagraphStyle('callout', fontName='Man', fontSize=9.8, leading=14.6, textColor=BODY),
    'formula': ParagraphStyle('formula', fontName='Mono', fontSize=9, leading=13, textColor=INK),
    'quote': ParagraphStyle('quote', fontName='Dela', fontSize=15, leading=20, textColor=INK, spaceBefore=10, spaceAfter=12),
    'li': ParagraphStyle('li', fontName='Man', fontSize=10.2, leading=15.2, textColor=BODY),
}


def norm_space(s):
    return re.sub(r'\s+', ' ', s)


class Node:
    def __init__(self, tag, attrs, parent=None):
        self.tag, self.attrs, self.parent, self.kids = tag, dict(attrs), parent, []

    def cls(self):
        return self.attrs.get('class', '').split()


class Tree(HTMLParser):
    VOID = {'br', 'img', 'hr', 'meta', 'link', 'input'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node('root', [])
        self.cur = self.root

    def handle_starttag(self, tag, attrs):
        n = Node(tag, attrs, self.cur)
        self.cur.kids.append(n)
        if tag not in self.VOID:
            self.cur = n

    def handle_endtag(self, tag):
        n = self.cur
        while n is not self.root and n.tag != tag:
            n = n.parent
        if n is not self.root:
            self.cur = n.parent

    def handle_data(self, data):
        self.cur.kids.append(data)


def find(node, pred):
    if isinstance(node, str):
        return None
    if pred(node):
        return node
    for k in node.kids:
        r = find(k, pred)
        if r:
            return r
    return None


def inline(node, skip_tags=()):
    """Turn inline HTML into reportlab paragraph markup."""
    out = []
    for k in node.kids:
        if isinstance(k, str):
            t = html.escape(norm_space(k), quote=False)
            t = t.replace('※', '<font name="DejaVu">※</font>')
            out.append(t)
            continue
        if k.tag in skip_tags or 'tag-plan' in k.cls():
            continue
        inner = inline(k, skip_tags)
        if k.tag in ('b', 'strong'):
            out.append(f'<font name="ManB">{inner}</font>')
        elif k.tag == 'code':
            out.append(f'<font name="Mono" size="8.6">{inner}</font>')
        elif k.tag == 'i' and not k.kids:
            continue  # icon placeholders
        elif k.tag == 'br':
            out.append('<br/>')
        else:
            out.append(inner)
    return ''.join(out)


def text_of(node):
    return ''.join(k if isinstance(k, str) else text_of(k) for k in node.kids)


class GoldRule(Flowable):
    def __init__(self, width=28 * mm, thick=2.2):
        super().__init__()
        self.w, self.t = width, thick

    def wrap(self, *_):
        return self.w, self.t + 4

    def draw(self):
        self.canv.setFillColor(GOLD)
        self.canv.rect(0, 2, self.w, self.t, stroke=0, fill=1)


def callout(markup, width):
    p = Paragraph(markup, S['callout'])
    t = Table([[p]], colWidths=[width])
    t.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), PANEL),
        ('LINEBEFORE', (0, 0), (0, -1), 2.6, GOLD),
        ('LEFTPADDING', (0, 0), (-1, -1), 12), ('RIGHTPADDING', (0, 0), (-1, -1), 12),
        ('TOPPADDING', (0, 0), (-1, -1), 9), ('BOTTOMPADDING', (0, 0), (-1, -1), 10),
    ]))
    return [Spacer(1, 3), t, Spacer(1, 9)]


def formula(markup, width):
    t = Table([[Paragraph(markup, S['formula'])]], colWidths=[width])
    t.setStyle(TableStyle([
        ('BOX', (0, 0), (-1, -1), 0.6, RULE),
        ('LEFTPADDING', (0, 0), (-1, -1), 10), ('TOPPADDING', (0, 0), (-1, -1), 7),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 8),
    ]))
    return [t, Spacer(1, 8)]


def table(node, width):
    rows, header = [], 0
    for sec in node.kids:
        if isinstance(sec, str):
            continue
        for tr in sec.kids:
            if isinstance(tr, str) or tr.tag != 'tr':
                continue
            cells = []
            for c in tr.kids:
                if isinstance(c, str) or c.tag not in ('td', 'th'):
                    continue
                m = inline(c)
                if c.tag == 'td' and m.strip() in ('Planned', 'Retired'):
                    m = f'<font color="#6b6b6b">{m}</font>'
                if c.tag == 'td':
                    m = m.replace('<font name="ManB">Live</font>', '<font name="ManB" color="#8a6408">Live</font>')
                cells.append(Paragraph(m, S['th'] if c.tag == 'th' else S['cell']))
            if sec.tag == 'thead':
                header += 1
            rows.append(cells)
    n = max(len(r) for r in rows)
    # column widths: weight by the longest text in each column
    lens = [0] * n
    for r in rows:
        for i, c in enumerate(r):
            lens[i] = max(lens[i], min(len(c.getPlainText()), 70))
    lens = [max(l, 12) for l in lens]
    tot = sum(lens)
    widths = [width * l / tot for l in lens]
    t = Table(rows, colWidths=widths, repeatRows=header, hAlign='LEFT')
    t.setStyle(TableStyle([
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('LINEBELOW', (0, 0), (-1, header - 1 if header else 0), 1.1, INK),
        ('LINEBELOW', (0, header), (-1, -1), 0.4, RULE),
        ('LEFTPADDING', (0, 0), (-1, -1), 5), ('RIGHTPADDING', (0, 0), (-1, -1), 7),
        ('TOPPADDING', (0, 0), (-1, -1), 5), ('BOTTOMPADDING', (0, 0), (-1, -1), 5),
    ]))
    return [Spacer(1, 2), t, Spacer(1, 10)]


def items(node, ordered):
    lis = [k for k in node.kids if not isinstance(k, str) and k.tag == 'li']
    flow = ListFlowable(
        [ListItem(Paragraph(inline(li), S['li']), leftIndent=14, value=i + 1 if ordered else None) for i, li in enumerate(lis)],
        bulletType='1' if ordered else 'bullet', start=1 if ordered else None,
        bulletFontName='ManB' if ordered else 'Man', bulletFontSize=9.5 if ordered else 9,
        bulletColor=GOLD, leftIndent=14, bulletDedent=12, spaceBefore=0, spaceAfter=0,
    )
    return [flow, Spacer(1, 8)]


def build_story(article, width):
    story, pending_h2 = [], None

    def flush(flows):
        nonlocal pending_h2
        if pending_h2:
            story.append(KeepTogether(pending_h2 + flows[:1]))
            story.extend(flows[1:])
            pending_h2 = None
        else:
            story.extend(flows)

    def walk(node):
        nonlocal pending_h2
        for k in node.kids:
            if isinstance(k, str):
                continue
            c = k.cls()
            if k.tag == 'header':
                walk(k)
            elif k.tag == 'h2':
                plan = find(k, lambda n: 'tag-plan' in n.cls())
                title = inline(k)
                if plan:
                    title += '  <font name="ManB" size="9" color="#6b6b6b">PLANNED</font>'
                if pending_h2:
                    story.extend(pending_h2)
                pending_h2 = [Paragraph(title, S['h2']), GoldRule(), Spacer(1, 6)]
            elif k.tag == 'h3':
                flush([Paragraph(inline(k), S['h3'])])
            elif k.tag == 'p':
                style = S['kick'] if 'kick' in c else S['sub'] if 'doc-sub' in c else S['muted'] if 'muted' in c else S['body']
                flush([Paragraph(inline(k), style)])
            elif k.tag in ('ul', 'ol'):
                flush(items(k, k.tag == 'ol'))
            elif k.tag == 'div' and 'callout' in c:
                flush(callout(inline(k), width))
            elif k.tag == 'div' and 'formula' in c:
                flush(formula(inline(k), width))
            elif k.tag == 'div' and 'scroll' in c:
                tb = find(k, lambda n: n.tag == 'table')
                if tb:
                    flush(table(tb, width))
            elif k.tag == 'table':
                flush(table(k, width))
            elif k.tag == 'blockquote':
                flush([Paragraph(inline(k), S['quote'])])
            else:
                walk(k)

    walk(article)
    if pending_h2:
        story.extend(pending_h2)
    return story


def cover(canvas, doc):
    w, h = A4
    canvas.saveState()
    canvas.setFillColor(colors.black)
    canvas.rect(0, 0, w, h, stroke=0, fill=1)
    size = 120 * mm
    canvas.drawImage(COIN, (w - size) / 2, h * 0.43, size, size, mask='auto')
    canvas.setFillColor(colors.white)
    canvas.setFont('Dela', 34)
    canvas.drawCentredString(w / 2, h * 0.34, 'THE TWAX PROTOCOL')
    canvas.setFont('Man', 12.5)
    canvas.setFillColor(colors.HexColor('#cfcfcf'))
    canvas.drawCentredString(w / 2, h * 0.34 - 26, 'A community coin on Xeris Mainnet Beta, traded against XRS')
    canvas.setFillColor(GOLD_LIGHT)
    canvas.setFont('ManB', 10.5)
    canvas.drawCentredString(w / 2, h * 0.34 - 60, 'WHITE PAPER  ·  VERSION 2.1  ·  18 DECEMBER 2026')
    canvas.setFillColor(colors.HexColor('#9a9a9a'))
    canvas.setFont('Mono', 9)
    canvas.drawCentredString(w / 2, h * 0.34 - 82, 'Token ID  lp_twax-0mjttf5aik')
    canvas.setFont('Man', 8.2)
    canvas.drawCentredString(w / 2, 22 * mm, 'Nothing in this paper is financial advice or a promise of price, liquidity or returns.')
    canvas.drawCentredString(w / 2, 22 * mm - 12, 'TWAX is a community project, not an official Xeris Technologies product.')
    canvas.restoreState()


def page(canvas, doc):
    w, h = A4
    canvas.saveState()
    canvas.setStrokeColor(RULE)
    canvas.setLineWidth(0.5)
    canvas.line(20 * mm, 15 * mm, w - 20 * mm, 15 * mm)
    canvas.setFont('ManB', 7.8)
    canvas.setFillColor(MUTED)
    canvas.drawString(20 * mm, 10 * mm, 'THE TWAX PROTOCOL  ·  VERSION 2.1')
    canvas.drawRightString(w - 20 * mm, 10 * mm, f'Page {doc.page - 1}')
    canvas.restoreState()


def main():
    tree = Tree()
    tree.feed(open(SRC, encoding='utf-8').read())
    article = find(tree.root, lambda n: n.tag == 'article' and n.attrs.get('id') == 'doc')
    if not article:
        sys.exit('No <article id="doc"> in src/whitepaper.html')

    w, h = A4
    margin = 20 * mm
    width = w - 2 * margin
    doc = BaseDocTemplate(OUT, pagesize=A4, title='The TWAX Protocol, Version 2.1', author='TWAX community',
                          subject='TWAX white paper', leftMargin=margin, rightMargin=margin,
                          topMargin=18 * mm, bottomMargin=22 * mm)
    doc.addPageTemplates([
        PageTemplate(id='cover', frames=[Frame(0, 0, w, h, id='c')], onPage=cover),
        PageTemplate(id='body', frames=[Frame(margin, 22 * mm, width, h - 40 * mm, id='b', leftPadding=0, rightPadding=0)], onPage=page),
    ])
    story = [NextPageTemplate('body'), PageBreak()] + build_story(article, width)
    doc.build(story)
    print('wrote', os.path.relpath(OUT, ROOT), f'({doc.page} pages)')


if __name__ == '__main__':
    main()
