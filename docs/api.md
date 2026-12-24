# HTTP API

由单文件版 [`standalone/worker.js`](../standalone/worker.js) 提供，部署方法见[自行部署](deploy.md)。完整版网页应用（包括 `pay.yanhekt.org`）的接口只供本站页面使用，不对外开放。

除网页 `/` 外，以下数据接口支持 POST；标注 GET 的也支持使用查询参数传入链接。请求链接应为钉钉复制的完整一卡通 URL。接口成功时返回相应格式；发生错误时返回 JSON：`{"ok":false,"error":{"code":"错误代码","message":"错误说明"}}`。

| 路径 | 方法 | 成功返回 | 用途 |
|---|---|---|---|
| `/` | GET | HTML 网页 | 输入链接并显示付款码、余额；自动刷新。 |
| `/api/card` | GET / POST | JSON | 返回 `ok`、`balance`、`code`、`qr`、`fetchedAt`、`refreshAfter`。`qr` 是 PNG 的 Base64 Data URL；没有图片时为 `null`。默认刷新间隔为 55 秒。 |
| `/qr.html` | GET / POST | HTML | 可直接显示的二维码和余额页面。GET 页面会约每 55 秒自动重新加载；POST 返回单次结果，适合快捷指令配合“快速查看”。 |
| `/qr.png` | GET / POST | PNG 图片 | 直接返回二维码图像。若学校页面没有二维码图片，会返回错误。 |
| `/code` | GET / POST | 纯文本 | 返回学校页面中解析到的付款码内容，可用于自行生成二维码。 |
| `/balance` | GET / POST | 纯文本 | 返回余额数字，例如 `264.41`。 |
| `/health` | GET | JSON | Worker 健康检查，正常时返回 `{"ok":true}`；不请求学校服务器。 |

`/favicon.svg`、`/favicon.ico` 和 `/apple-touch-icon.png` 等路径提供网页图标，不需要提交一卡通链接。

## POST 请求示例

**推荐：JSON 请求**（把 `https://你的 Worker 域名` 替换为自己的域名；不要把真实链接或 `openid` 发给他人）：

```bash
curl 'https://你的-worker-域名/api/card' \
  -H 'Content-Type: application/json' \
  -H 'X-Access-Key: 你的访问密钥' \
  --data '{"link":"https://dkykt.info.bit.edu.cn/home/openHomePage?openid=你的openid"}'
```

如果部署没有设置 `ACCESS_KEY`，删除 `X-Access-Key` 这一行。也可以用表单格式 `link=完整链接`，或将完整链接作为 `text/plain` 请求体；JSON 格式最便于集成。POST 请求中链接放在请求体，而不是 URL 中。

**GET 请求**也可通过 `?link=` 传入 URL 编码后的完整链接，例如：

```text
https://你的-worker-域名/api/card?link=<URL 编码后的完整一卡通链接>
```

GET 方便在地址栏测试，但完整链接会出现在 URL、浏览器历史记录以及可能的访问日志中，含 `openid` 的链接不建议这样传递。若必须通过 GET 使用访问密钥，Worker 也接受 `?key=`，但该参数同样可能被记录；优先使用 POST 的 `X-Access-Key` 请求头。

## 常见错误与排查

| 错误 | 含义与处理 |
|---|---|
| `MISSING_LINK`、`INVALID_LINK`、`WRONG_HOST`、`MISSING_OPENID`、`INVALID_OPENID` | 输入不是完整的一卡通链接、链接域名不正确或没有有效 `openid`。回到钉钉重新复制完整链接，不要自行删改参数。 |
| `UNAUTHORIZED`（HTTP 401） | 此 Worker 已设置 `ACCESS_KEY`，但请求没有携带正确密钥。网页端向部署者获取；API 使用 `X-Access-Key` 请求头。 |
| `QR_NOT_FOUND`、`UPSTREAM_ERROR`（HTTP 502） | 学校页面结构变化、链接失效或学校服务器返回错误。先从钉钉重新复制链接；若仍失败，稍后再试。 |
| `UPSTREAM_UNREACHABLE`（HTTP 504） | Worker 在超时内无法连接学校服务器，通常是网络或上游服务暂时不可用；稍后重试。 |
| `QR_IMAGE_NOT_FOUND` | 学校页面未提供二维码图片。若响应中仍能取得付款码内容，可改用 `/code` 并自行生成二维码。 |
| `NOT_FOUND`、`METHOD_NOT_ALLOWED` | 请求路径不存在或 HTTP 方法不受支持；检查接口路径和上表中的方法。 |

排查时请勿把真实一卡通链接、`openid`、付款码或访问密钥贴到 Issue 中。如问题持续存在，可以提交不含个人凭证的错误代码、HTTP 状态码和复现步骤。
