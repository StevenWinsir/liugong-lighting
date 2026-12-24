"""从 Noto Sans SC 的完整 TTF 生成本目录的 WOFF，只在更换字体时使用。用法见 README.md。"""
import sys

from fontTools import subset
from fontTools.ttLib import TTFont

source, target, coverage = sys.argv[1:4]
font = TTFont(source)
if coverage == "gbk":
    # 粗体只用在标题和表头，保留 GBK 的全部汉字和常用符号
    blocks = [
        (0x20, 0x7F), (0xA0, 0x180), (0x2000, 0x2070), (0x20A0, 0x20C0),
        (0x2100, 0x2700), (0x3000, 0x3040), (0xFF00, 0xFFF0),
    ]
    unicodes = {code for start, end in blocks for code in range(start, end)}
    for lead in range(0x81, 0xFF):
        for trail in range(0x40, 0xFF):
            try:
                unicodes.add(ord(bytes([lead, trail]).decode("gbk")))
            except (UnicodeDecodeError, TypeError):
                pass
else:
    unicodes = set(font.getBestCmap())

options = subset.Options()
options.hinting = False
options.layout_features = ["kern"]
options.name_IDs = ["*"]
options.notdef_outline = True
subsetter = subset.Subsetter(options)
subsetter.populate(unicodes=unicodes)
subsetter.subset(font)
font.flavor = "woff"
font.save(target)
print(target, len(font.getBestCmap()), "个字符")
