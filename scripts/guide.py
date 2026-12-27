"""Render the local Panorama guide as one offline HTML file (Python 3.11+)."""
import argparse
import base64
import html
from pathlib import Path
import re
import unicodedata

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"


def picture(path):
    return "data:image/png;base64," + base64.b64encode(path.read_bytes()).decode("ascii")


def inline(s):
    escaped = html.escape(s, quote=False)
    escaped = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", escaped)
    return re.sub(r"`([^`]+)`", r"<code>\1</code>", escaped)


def anchor(title):
    plain = unicodedata.normalize("NFKD", title.lower()).encode("ascii", "ignore").decode()
    return re.sub("[^a-z0-9]+", "-", plain).strip("-")


def render_body(lines):
    # The guide uses just paragraphs, simple lists, tables and a single warning.
    blocks = []
    for group in lines.strip().split("\n\n"):
        rows = group.strip().splitlines()
        first = rows[0]
        if first.startswith("|"):
            cells = [[inline(s.strip()) for s in r.strip("|").split("|")] for r in rows]
            headings = "".join(f'<th scope="col">{s}</th>' for s in cells[0])
            entries = "".join(f'<tr><th scope="row">{key}</th><td>{value}</td></tr>' for key, value in cells[2:])
            blocks.append(f"<table><thead><tr>{headings}</tr></thead><tbody>{entries}</tbody></table>")
        elif first.startswith("> "):
            blocks.append(f"<aside>{inline(first[2:])}</aside>")
        elif first.startswith(("1. ", "- ")):
            kind = "ol" if first.startswith("1.") else "ul"
            entries = "".join("<li>" + inline(re.sub(r"^(?:\d+\.|-) ", "", r)) + "</li>" for r in rows)
            blocks.append(f"<{kind}>{entries}</{kind}>")
        else:
            blocks.append(f"<p>{inline(group.strip())}</p>")
    return "\n".join(blocks)


CSS = """
:root{color-scheme:dark;--bg:#10151b;--paper:#151c24;--line:#2c3742;--text:#d3dce6;--muted:#a8b7c8;--high:#f5f8fc;--accent:#76ddce;--gold:#efd2a0}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.6 "Segoe UI Variable","Segoe UI",sans-serif}
a{color:inherit;text-underline-offset:4px}a:hover{color:var(--accent)}
a:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
header{border-bottom:1px solid var(--line)}
.bar,main{width:min(1130px,91vw);margin:auto}
.bar,.brand{display:flex;align-items:center;gap:12px}
.bar{min-height:74px;justify-content:space-between}
.brand{font-size:17px;font-weight:650;color:var(--high);text-decoration:none}
.bar>span{font-size:14px;color:var(--muted)}
main{display:grid;grid-template-columns:235px minmax(0,1fr);gap:clamp(34px,6vw,86px);padding:44px 0 75px}
nav{position:sticky;top:24px;align-self:start;max-height:calc(100vh - 45px);overflow:auto;font-size:15px}
nav p,.kicker{color:var(--accent);font-size:12px;font-weight:650;text-transform:uppercase;letter-spacing:.13em;margin:0 0 14px}
nav a{display:block;color:var(--muted);text-decoration:none;padding:7px 0;line-height:1.35}
nav a:hover,summary{color:var(--high)}
nav details{display:none}
article{min-width:0;overflow-wrap:anywhere}
h1,h2{color:var(--high);line-height:1.18;letter-spacing:-.03em;font-weight:650}
h1{font-size:clamp(33px,4.1vw,51px);margin:0 0 12px}
h2{font-size:clamp(23px,3vw,30px);margin:0 0 20px}
strong{font-weight:620;color:var(--high)}
.lead{margin:0 0 26px;color:var(--muted);font-size:18px}
figure{margin:0}
figure img,details img{width:100%;height:auto;display:block;border:1px solid var(--line);border-radius:8px}
figcaption{color:var(--muted);font-size:14px;margin:9px 0}
summary{cursor:pointer;color:var(--gold);font-size:15px;padding:4px 0 12px}
section{padding:34px 0 26px;border-bottom:1px solid var(--line);scroll-margin-top:6px}
ol,ul{padding-left:1.5em;margin:16px 0}
li{margin:9px 0;padding-left:.38em}
li::marker{font-weight:650;color:var(--accent)}
aside{border-left:3px solid var(--gold);padding:12px 20px;background:var(--paper)}
code{color:var(--gold);font: .92em Consolas,monospace}
table{width:100%;border-collapse:collapse;font-size:15px}
td,th{padding:12px 14px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{width:32%;color:var(--high);font-weight:600}
thead th{background:var(--paper);color:var(--muted);font-size:14px}
footer{padding-top:25px}footer a{color:var(--accent)}
@media(max-width:850px){
 main{display:block;padding:18px 0 48px;width:min(92vw,700px)}
 nav{max-height:none;position:static;border-bottom:1px solid var(--line);margin:0 0 27px;padding:0 0 6px}
 nav .desktop,.bar>span{display:none}
 nav details{display:block}
 nav a{padding:10px 0}
 th,td{padding:10px 6px}th{width:37%}
 .lead{font-size:16px}
}
@media print{
 :root{color-scheme:light;--text:#1b222a;--high:#111;--muted:#333;--accent:#174b48;--gold:#703e08;--bg:white;--line:#ddd;--paper:#f5f5f5}
 main,.bar{width:100%;display:block;padding:0}.bar{min-height:0}nav,footer,details,figure,.brand img{display:none}
 h1{font-size:24pt}h2{font-size:16pt;break-after:avoid}
 body,table,.lead{font-size:10pt}section{padding:14px 0}tr,li,aside{break-inside:avoid}
}
"""


def render():
    guide = (DOCS / "guide.md").read_text(encoding="utf-8").strip()
    intro, *chapters = guide.split("\n## ")
    version = re.search(r"Version (\d+\.\d+\.\d+)", intro).group(1)
    logo = picture(ROOT / "ui/public/icon.png")
    wide = picture(DOCS / f"screenshots/panorama-{version}.png")
    listing = picture(DOCS / f"screenshots/liste-{version}.png")
    nav, body = [], []
    for chapter in chapters:
        title, section = chapter.split("\n", 1)
        ref = anchor(title)
        nav.append(f'<a href="#{ref}">{inline(title)}</a>')
        body.append(f'<section id="{ref}"><h2>{inline(title)}</h2>{render_body(section)}</section>')
    return f"""<!doctype html>
<html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'">
<title>League Accounts Panorama {version} · Guide utilisateur</title>
<style>{CSS}</style></head>
<body id="haut">
<header><div class="bar"><a class="brand" href="#haut"><img src="{logo}" width="36" height="36" alt="">League Accounts</a><span>Windows x64 &nbsp; · &nbsp; Version {version}</span></div></header>
<main><nav aria-label="Sommaire"><div class="desktop"><p>Sommaire</p>{''.join(nav)}</div>
<details><summary>Sommaire du guide</summary>{''.join(nav)}</details></nav>
<article><p class="kicker">Guide utilisateur &nbsp; / &nbsp; {version}</p>
<h1>League Accounts Panorama</h1>
<p class="lead">Ajouter ses comptes, retrouver un profil et se connecter à LoL ou TFT.</p>
<figure><img src="{wide}" alt="Vue Panorama avec le profil Orée sélectionné dans le ruban de huit comptes." width="1400" height="800">
<figcaption>Vue Panorama · Profils fictifs</figcaption></figure>
<details><summary>Voir aussi la bibliothèque en liste</summary>
<img src="{listing}" alt="À gauche, la liste des comptes et leurs rangs. À droite, les statistiques du profil choisi." width="1400" height="800"></details>
{''.join(body)}<footer><a href="#haut">Retour au début ↑</a></footer>
</article></main></body></html>"""


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    target = parser.parse_args().destination
    if target.suffix.lower() != ".html":
        parser.error("Expected an .html path")
    target.write_text(render(), encoding="utf-8")
