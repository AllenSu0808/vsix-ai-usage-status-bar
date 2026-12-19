# /// script
# requires-python = ">=3.10"
# dependencies = ["fonttools>=4.50", "skia-pathops>=0.8"]
# ///
"""將 scripts/icons/*.svg 轉成狀態列用的圖示字型 media/ai-usage-icons-v2.woff。

執行方式：``uv run scripts/build-icon-font.py``

圖示來源為 lobe-icons（MIT 授權）的單色 SVG，viewBox 皆為 0 0 24 24。
"""

from __future__ import annotations

import logging
import xml.etree.ElementTree as ET
from pathlib import Path

import pathops
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.svgLib.path import parse_path

ROOT = Path(__file__).resolve().parent.parent
ICON_DIR = ROOT / "scripts" / "icons"
OUTPUT = ROOT / "media" / "ai-usage-icons-v2.woff"

# 圖示檔名 → Unicode 私用區字碼（須與 package.json 的 contributes.icons 一致）
GLYPHS: dict[str, int] = {
    "claudecode": 0xE001,
    "codex": 0xE002,
    "antigravity": 0xE003,
}

UNITS_PER_EM = 1000
VIEWBOX = 24.0
# 上下左右各留 1/16 邊距，與 codicon 視覺大小接近
PADDING = UNITS_PER_EM / 16
SCALE = (UNITS_PER_EM - 2 * PADDING) / VIEWBOX

SVG_NS = "{http://www.w3.org/2000/svg}"


def load_svg_path(svg_file: Path) -> pathops.Path:
    """讀取 SVG 所有 path，並將 evenodd 填色規則轉成 TrueType 可用的非零規則。"""
    root = ET.parse(svg_file).getroot()
    evenodd = root.get("fill-rule") == "evenodd"
    result = pathops.Path()
    for element in root.iter(f"{SVG_NS}path"):
        path = pathops.Path()
        parse_path(element.get("d", ""), path.getPen())
        if evenodd or element.get("fill-rule") == "evenodd":
            path.fillType = pathops.FillType.EVEN_ODD
        # simplify 會輸出以非零規則等價的輪廓
        path.simplify()
        result = pathops.op(result, path, pathops.PathOp.UNION)
    return result


def build_glyph(svg_file: Path):
    """將 SVG 縮放、翻轉 Y 軸後繪製成 TrueType 字符。"""
    tt_pen = TTGlyphPen(None)
    # SVG 的 Y 軸向下，字型的 Y 軸向上，故以 -SCALE 翻轉
    transform = (SCALE, 0, 0, -SCALE, PADDING, VIEWBOX * SCALE + PADDING)
    pen = TransformPen(Cu2QuPen(tt_pen, max_err=1.0, reverse_direction=True), transform)
    load_svg_path(svg_file).draw(pen)
    return tt_pen.glyph()


def main() -> None:
    """建立字型並輸出為 WOFF。"""
    glyph_order = [".notdef", *GLYPHS]
    glyphs = {".notdef": TTGlyphPen(None).glyph()}
    for name in GLYPHS:
        glyphs[name] = build_glyph(ICON_DIR / f"{name}.svg")

    fb = FontBuilder(UNITS_PER_EM, isTTF=True)
    fb.setupGlyphOrder(glyph_order)
    fb.setupCharacterMap({code: name for name, code in GLYPHS.items()})
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics({name: (UNITS_PER_EM, 0) for name in glyph_order})
    fb.setupHorizontalHeader(ascent=UNITS_PER_EM, descent=0)
    fb.setupNameTable({"familyName": "ai-usage-icons", "styleName": "Regular"})
    fb.setupOS2(sTypoAscender=UNITS_PER_EM, sTypoDescender=0, usWinAscent=UNITS_PER_EM, usWinDescent=0)
    fb.setupPost()
    fb.font.flavor = "woff"
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    fb.save(str(OUTPUT))
    logging.info("已輸出 %s", OUTPUT.relative_to(ROOT))


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    main()
