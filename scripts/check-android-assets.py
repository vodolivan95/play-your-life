"""Проверка локальных ссылок в готовом APK по правилам MainActivity.bundledResponse."""
from html.parser import HTMLParser
import re
import sys
from urllib.parse import unquote, urljoin, urlsplit
from zipfile import ZipFile

HOME = "https://playyourlife.ru/"


class EntryPage(HTMLParser):
    def __init__(self):
        super().__init__()
        self.files = set()
        self.modules = 0

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == "script" and values.get("src"):
            ref = values["src"]
            if values.get("type") == "module":
                self.modules += 1
        elif tag == "link" and values.get("rel") in {
            "stylesheet", "modulepreload", "preload", "manifest", "icon", "apple-touch-icon"
        }:
            ref = values.get("href")
        else:
            return
        if not ref:
            raise ValueError(f"Пустой адрес ресурса {tag}")
        url = urlsplit(urljoin(HOME, ref))
        path = unquote(url.path[1:])
        if (url.scheme != "https" or url.netloc != urlsplit(HOME).netloc
                or not re.fullmatch(r"[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)*", path)
                or any(part in {".", ".."} for part in path.split("/"))):
            raise ValueError(f"Ресурс недоступен из APK: {ref}")
        self.files.add("assets/" + path)


def verify(filename):
    with ZipFile(filename) as apk:
        page = EntryPage()
        page.feed(apk.read("assets/index.html").decode("utf-8"))
        page.close()
        if not page.modules:
            raise ValueError("Нет стартового JS-модуля")
        present = {info.filename for info in apk.infolist() if info.file_size > 0}
        missing = sorted(page.files - present)
        if missing:
            raise ValueError(f"Нет ресурсов запуска ({len(missing)}): " + ", ".join(missing))
        print(f"APK_STARTUP_ASSETS_PASS: {len(page.files)}")


if __name__ == "__main__":
    verify(sys.argv[1])
