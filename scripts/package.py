"""Validate the sources and assemble the portable Windows release, without publishing."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory
import tomllib
import zipfile

import guide

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "release"
BINARY = "LeagueAccountsV1.exe"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read(path):
    return (ROOT / path).read_text(encoding="utf-8-sig")


def sources():
    native = json.loads(read("src-tauri/tauri.conf.json"))
    version = native["version"]
    require(re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version), "Invalid release version")
    npm_lock = json.loads(read("package-lock.json"))
    versions = {
        "package.json": json.loads(read("package.json"))["version"],
        "package-lock.json": npm_lock["version"],
        "package-lock.json root": npm_lock["packages"][""]["version"],
        "Cargo.toml": tomllib.loads(read("Cargo.toml"))["package"]["version"],
        "src-tauri/Cargo.toml": tomllib.loads(read("src-tauri/Cargo.toml"))["package"]["version"],
    }
    crates = tomllib.loads(read("Cargo.lock"))["package"]
    for name in ("leagueaccounts", "leagueaccounts-app"):
        versions["Cargo.lock " + name] = next(c["version"] for c in crates if c["name"] == name)
    for name, value in versions.items():
        require(value == version, f"{name} uses {value}, expected {version}")
    for path in ["README.md", "README-V1.md", "docs/guide.md", "ui/src/mock.ts"]:
        require(version in read(path), f"{path} lacks the current version")
    docs = [*ROOT.glob("*.md"), *ROOT.glob("docs/*.md"), *ROOT.glob("tests/*.md")]
    for doc in docs:
        for link in re.findall(r"\]\(([^)]+)\)", read(doc)):
            if link.startswith(("https://", "http://", "#", "mailto:")):
                continue
            target = (doc.parent / link.split("#")[0]).resolve()
            require(target.is_relative_to(ROOT) and target.exists(), f"Broken link in {doc.name}: {link}")
    html = guide.render()
    require(f"Panorama {version}" in html and html.count("<section ") >= 8, "Incomplete guide")
    return version, html


def assemble(version, html):
    binary = (ROOT / "target/release" / BINARY).read_bytes()
    require(binary.startswith(b"MZ"), "Windows executable expected")
    offset = int.from_bytes(binary[60:64], "little")
    require(binary[offset:offset+6] == b"PE\0\0\x64\x86", "Windows x64 expected")
    require(any(("FileVersion\0" + pad + version + "\0").encode("utf-16le") in binary
                for pad in ("", "\0")), "Wrong Windows file version")
    require((ROOT / "dist/index.html").is_file(), "Build the user interface first")
    for js in (ROOT / "dist/assets").glob("*.js"):
        require("Hextech Fox#EUW" not in read(js), "Development data in production bundle")
    intro = f"""# League Accounts Panorama {version}

1. Extrais toute l’archive dans un dossier stable sur Windows x64.
2. Ouvre **{BINARY}**. Microsoft Edge WebView2 et le Riot Client sont requis pour la connexion standard.
3. Ajoute un profil avec **Ctrl + N** ou choisis **Paramètres → Données → Importer**.

L’ancien export de LeagueAccounts peut contenir des mots de passe en clair. Garde ce fichier privé.
Panorama exclut les mots de passe de ses nouveaux exports.

[Guide illustré hors ligne](Guide.html) · [Guide en texte](Guide.md) · [Licence](LICENSE) · [Crédits](THIRD_PARTY_ASSETS.md)

Application portable non signée. Projet indépendant de Riot Games et d’OP.GG.
"""
    # Explicit file allowlist. Never include a working directory or a user profile.
    files = {
        BINARY: binary,
        "README.md": intro.encode("utf-8-sig"),
        "Guide.html": html.encode("utf-8"),
        "Guide.md": read("docs/guide.md").encode("utf-8-sig"),
        "LICENSE": (ROOT / "LICENSE").read_bytes(),
        "THIRD_PARTY_ASSETS.md": (ROOT / "THIRD_PARTY_ASSETS.md").read_bytes(),
    }
    OUT.mkdir(exist_ok=True)
    name = f"League-Account-Manager-{version}-Windows-x64.zip"
    with TemporaryDirectory(dir=OUT) as work:
        staging = Path(work) / name
        with zipfile.ZipFile(staging, "w") as archive:
            for path, data in sorted(files.items()):
                entry = zipfile.ZipInfo(path)
                archive.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=7)
        with zipfile.ZipFile(staging) as archive:
            require(archive.namelist() == sorted(files), "Unexpected archive inventory")
            for path, data in files.items():
                require(archive.read(path) == data, f"Archive mismatch: {path}")
        digest = sha256(staging.read_bytes()).hexdigest()
        sums = staging.with_name(name + ".sha256")
        sums.write_text(f"{digest}  {name}\n", encoding="ascii", newline="\n")
        staging.replace(OUT / name)
        sums.replace(OUT / sums.name)
    print(f"{name}  SHA-256 {digest}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Check manifests and documentation without building a ZIP")
    args = parser.parse_args()
    release, manual = sources()
    print(f"Version {release} and documentation verified")
    if not args.check:
        assemble(release, manual)
