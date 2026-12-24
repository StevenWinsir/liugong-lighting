# 嵌入文件用的中文字体

报价单 PDF 和审核稿水印使用，由 Worker 读取，不会下载到访问者的浏览器（网页仍用系统字体，见 handoff 7.3）。

| 文件 | 字数 | 用途 |
|---|---|---|
| `NotoSansSC-Regular.woff` | 30,890（完整） | 正文、水印。客户姓名、地名可能有生僻字，保留全部字 |
| `NotoSansSC-Bold.woff` | 22,462（GBK 全部汉字和常用符号） | 标题、表头、合计 |

- 字体是 Noto Sans SC（与思源黑体同源），授权为 [SIL Open Font License 1.1](OFL.txt)，允许随软件分发和嵌入文档。许可文件必须和字体放在一起。
- 来源：npm 包 `@expo-google-fonts/noto-sans-sc` 0.4.4 里的 `NotoSansSC_400Regular.ttf`、`NotoSansSC_700Bold.ttf`。
- 处理：去掉屏幕显示用的微调数据，再压缩为 WOFF。每个文件约 4.6 MB 至 6.2 MB。生成的 PDF 只嵌入用到的字，一份报价单约几十 KB。

更换字体时重新生成：

```bash
pip install fonttools
python build-subset.py NotoSansSC_400Regular.ttf NotoSansSC-Regular.woff all
python build-subset.py NotoSansSC_700Bold.ttf NotoSansSC-Bold.woff gbk
```
