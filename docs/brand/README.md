# Logo 源文件

由工作室提供，内容未作修改。使用规范见 [handoff 第 6 章](../handoff.md)。

R2 起文件移到页面实际使用的位置，不再另存一份：

| 文件 | 位置 |
|---|---|
| 横版、图形共 5 个 SVG | [public/brand](../../public/brand) |
| `favicon.svg` | [src/app/icon.svg](../../src/app/icon.svg)，浏览器图标 |

由上述文件转出、需要时应重新生成的图片：`src/app/favicon.ico`（32 像素）、`src/app/apple-icon.png`（手机桌面图标，180 像素，底色铺满）、`src/app/opengraph-image.png`（分享图，1200×630）。
