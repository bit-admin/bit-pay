# 自行部署

本仓库有两个版本，都需要一个 Cloudflare 账号：

| 方式 | 代码 | 需要命令行 | 功能 |
|---|---|---|---|
| 粘贴部署 | [`standalone/worker.js`](../standalone/worker.js)，单文件 | 否 | 付款码、余额和 [HTTP API](api.md)；没有分享功能，只做修复 |
| Wrangler 部署 | `src/`，完整网页应用 | 是 | 付款码、余额、付款结果、账单、限额和分享；不提供公开的 HTTP API |

## 方式一：粘贴部署

1. 在 Cloudflare 控制台进入 **Workers & Pages → Create → Hello World**，创建并部署一个 Worker。
2. 打开 Worker 的代码编辑器，删除默认代码，将本仓库 [`standalone/worker.js`](../standalone/worker.js) 的完整内容粘贴进去，再点 **Deploy**。
3. **建议设置访问密钥**：进入 **Settings → Variables and Secrets → Add**，类型选择 **Secret**，名称填写 `ACCESS_KEY`，值设置为足够长且不重复使用的密码，然后重新部署。启用后，网页会显示访问密钥输入框；API 请求需通过 `X-Access-Key` 请求头提供密钥。不要把密钥放在公开 URL 中。
4. 在 **Settings → Domains & Routes → Add → Custom domain** 绑定自己的域名。中国大陆网络通常无法访问 `workers.dev` 域名，因此需要使用自己的可访问域名。
5. 访问 `https://你的域名/health`。返回 `{"ok":true}` 表示 Worker 已启动；这只检查 Worker 是否在线，不会测试学校服务器或某个一卡通链接。

更新 Worker 时，用新版本 `standalone/worker.js` 替换已部署代码并重新 Deploy。

## 方式二：Wrangler 部署（完整版）

需要 Node.js 22.18 或更新版本。Wrangler 会随 `npm install` 一起安装。

```bash
git clone https://github.com/bit-admin/bit-pay.git
cd bit-pay
npm install
cp wrangler.example.json wrangler.json   # 个人配置，已被 .gitignore 忽略
npx wrangler login
openssl rand -base64 48 | npx wrangler secret put SEAL_KEY   # 必需，见下
npm run deploy                           # 测试、检查、构建并部署
```

`SEAL_KEY` 用来加密保存在浏览器里的凭证，至少 32 个字符。更换它会让所有已保存的凭证和未结束的分享立即失效，用户需要重新粘贴链接。本地开发时，把 `SEAL_KEY=…` 写进 `.dev.vars`，然后运行 `npm run dev`。

首次部署后，按方式一的第 3、4 步设置 `ACCESS_KEY` 和自定义域名。密钥也可以用 `wrangler secret put ACCESS_KEY` 设置。

`wrangler.json` 中的主要设置：

| 设置 | 说明 |
|---|---|
| `name` | Worker 名称 |
| `placement` | 让 Worker 在香港（`aws:ap-east-1`）附近运行，以缩短与北京学校服务器之间的距离 |
| `keep_vars` | 保留在控制台设置的普通变量；Secret 类型的变量不受部署影响 |
| `workers_dev` | 关闭 `*.workers.dev` 地址。如需在未绑定自定义域名时试用，可改为 `true` |
| `observability` | 关闭 Workers 日志 |
| `durable_objects`、`exports` | 分享功能和限额分享所需的存储 |
| `assets` | 构建后的网页文件 |
| `secrets` | 必须设置的密钥 |

## 从粘贴部署改用 Wrangler

可以直接升级原来的 Worker，域名和密钥都会保留。完整版不提供公开的 HTTP API，如果你在使用它，请继续用粘贴部署。

1. 把 `wrangler.json` 的 `name` 改成控制台里**完全相同**的名称，否则会新建一个 Worker。
2. 确认 `ACCESS_KEY`（如果有）的类型是 **Secret**，并按上面的步骤设置 `SEAL_KEY`。
3. 不要在配置里添加 `routes`，自定义域名继续在控制台管理。
4. 部署会覆盖线上代码和配置。如果曾在控制台中修改代码，请先备份；如果曾修改 `placement` 等设置，请同步到 `wrangler.json`。

升级后请继续使用 Wrangler 部署，不要再回到控制台粘贴代码。

自建部署的运行情况、域名可用性和访问密钥由部署者负责。
