# 🍜 BIT 付款码 · Apple 快捷指令 · Cloudflare Worker

> 不用打开钉钉，一键显示北京理工大学一卡通付款码（附带余额显示）。

### 👉 [点击获取快捷指令](https://www.icloud.com/shortcuts/103bf347daec4fa09719ea703a499b31)

### 👉 [点击使用网页版](https://pay.yanhekt.org)

> [!CAUTION]
> ⚠️ 本项目为个人制作的非官方工具，与北京理工大学、钉钉均无关联。详见文末[免责声明](#️-免责声明)。

---

## 目录

- [功能特点](#-功能特点)
- [效果预览](#-效果预览)
- [系统要求](#-系统要求)
- [安装与配置](#-安装与配置)
- [设置快捷入口（推荐）](#-设置快捷入口推荐)
- [常见问题](#-常见问题)
- [安全须知（务必阅读）](#-安全须知务必阅读)
- [工作原理](#-工作原理)
- [手动搭建（进阶）](#-手动搭建进阶)
- [Cloudflare Worker 网页版](#-网页版)
- [安卓用户](#-安卓用户)
- [免责声明](#️-免责声明)
- [许可证](#-许可证)

---

## ✨ 功能特点

- **一步出码**：不用打开钉钉、不用找入口，运行快捷指令直接显示付款码。
- **显示余额**：二维码下方和标题栏同时显示一卡通余额。
- **自动调亮屏幕**：显示付款码时自动把亮度调到最高，关闭后恢复原来的亮度，POS 机扫得更快。
- **跟随深色模式**：深色模式下页面变黑，二维码保留白色边框，扫码不受影响。
- **二维码放大显示**：比钉钉里的码更大、更清晰。
- **失败有提示**：链接失效或获取失败时弹出明确提示，告诉你怎么修复。
- **支持多种快捷入口**：轻点背面、操作按钮、锁屏小组件、主屏幕图标、Siri。
- **首次导入引导**：导入时自动提示粘贴链接，不用自己找哪个动作要改。

---

## 📸 效果预览


<p align="center">
  <img src="screenshots.png" width="50%" alt="截图" />
</p>

---

## 📋 系统要求

| 项目 | 要求 |
|---|---|
| 设备 | iPhone / iPad（也可在 Mac 上运行，但付款场景主要用 iPhone） |
| 系统 | 建议 iOS 17 或更新版本 |
| App | 系统自带的“快捷指令”（Shortcuts）app。如果被删除了，可以从 App Store 重新下载 |
| 账号 | 已在钉钉中开通北京理工大学一卡通 |
| 网络 | 需要联网（付款码是实时从学校服务器获取的） |

---

## 🚀 安装与配置

### 第 1 步：获取你的一卡通链接

1. 打开 **钉钉**，进入 **“一卡通”** 界面。
2. 点击右上角的 **三个点（···）**。
3. 点击 **“复制链接”**。

复制到的链接形如：

```
https://dkykt.info.bit.edu.cn/home/openHomePage?openid=XXXXXXXX
```

> 🔒 这个链接相当于你的一卡通凭证，**不要发给任何人**。原因见[安全须知](#-安全须知务必阅读)。

### 第 2 步：导入快捷指令

1. 在 iPhone 上用 **Safari** 打开本页顶部的 [iCloud 链接](#-点击获取快捷指令)。
2. 点击 **“获取快捷指令”**（Get Shortcut）。
3. 导入时会弹出一个问题：**“请粘贴你的钉钉一卡通链接”**，把第 1 步复制的链接粘贴进去。
4. 点击 **“添加快捷指令”**（Add Shortcut）。

### 第 3 步：运行测试

在“快捷指令”app 里点一下这个快捷指令。第一次运行时，系统可能会询问是否允许访问 `dkykt.info.bit.edu.cn`，选择 **“始终允许”**（Always Allow）。

看到二维码和余额，就说明配置成功了 🎉

> 💡 **导入时跳过了问题，或者以后需要更换链接？**
> 打开快捷指令进行编辑，找到最上方注释下面的 **“文本”（Text）** 动作，把里面的内容替换成你的链接即可。

---

## ⚡ 设置快捷入口（推荐）

快捷指令设置好以后，可以绑定到下面任意一种入口，排队时一个动作就能出码：

### 轻点背面（Back Tap）⭐ 最推荐

**设置 → 辅助功能 → 触控 → 轻点背面 → 轻点两下 → 选择本快捷指令**

（Settings → Accessibility → Touch → Back Tap → Double Tap）

拿起手机在背面敲两下就能出码，不用解锁找图标。

### 操作按钮（Action Button）

适用于 iPhone 15 Pro 及以后的机型。

**设置 → 操作按钮 → 快捷指令 → 选择本快捷指令**

（Settings → Action Button → Shortcut）

### 锁屏小组件

**长按锁屏 → 自定 → 锁定屏幕 → 添加小组件 → 快捷指令**

（Long-press Lock Screen → Customize → Add Widgets → Shortcuts）

### 主屏幕图标

在“快捷指令”app 里长按本快捷指令 → **共享** → **添加到主屏幕**（Add to Home Screen）。

### Siri

直接说 **“嘿 Siri，”** 加上快捷指令的名字。建议把快捷指令改成一个简短好念的名字，比如“付款码”。

---

## ❓ 常见问题

<details>
<summary><b>弹出“获取付款码失败”怎么办？</b></summary>

最常见的原因是链接里的 openid 已经失效。按[第 1 步](#第-1-步获取你的一卡通链接)重新从钉钉复制一次链接，替换快捷指令里“文本”（Text）动作的内容即可。

如果换了链接还是失败，可能是学校服务器暂时不可用，或者网页结构有变化，欢迎[提交 Issue](../../issues)（**注意不要在 Issue 里贴出你的链接或 openid**）。
</details>

<details>
<summary><b>弹出“没有找到 openid”怎么办？</b></summary>

说明“文本”（Text）动作里粘贴的内容不对。确认你粘贴的是**完整链接**，并且链接里包含 `openid=`。
</details>

<details>
<summary><b>提示网络错误 / 无法连接？</b></summary>

检查手机网络，或切换至校园网。
</details>

<details>
<summary><b>二维码过一会儿就不能用了？</b></summary>

付款码每分钟自动刷新，这是学校系统的安全设计。**每次付款前重新运行一次**快捷指令即可，不要用截图付款。
</details>

<details>
<summary><b>关闭二维码后屏幕变得很暗 / 一直很亮？</b></summary>

不同 iOS 版本读取和设置亮度的方式略有差异。编辑快捷指令，找到最后一个 **“设定亮度”**（Set Brightness）动作，直接改成一个固定值（比如 50%）即可。
</details>

<details>
<summary><b>中文显示成乱码？</b></summary>

检查快捷指令里 HTML 模板的 `<head>` 下面是否有 `<meta charset="utf-8">` 这一行。
</details>

<details>
<summary><b>运行时问我是否允许访问某个网站？</b></summary>

这是 iOS 的隐私保护机制。快捷指令只会访问 `dkykt.info.bit.edu.cn`（学校一卡通服务器），选择“始终允许”即可。如果看到其他域名，请不要允许，并检查你的快捷指令来源。
</details>

<details>
<summary><b>会被收取额外费用吗？会自动扣款吗？</b></summary>

不会。快捷指令只负责**显示**付款码，跟你在钉钉里打开付款码是一样的。只有 POS 机扫码时才会扣款。
</details>

---

## 🔒 安全须知（务必阅读）

### 你的链接 = 你的一卡通凭证

链接里的 `openid` 就是学校系统识别你身份的凭证。**任何人拿到它，都能显示你的付款码并用你的余额消费。**

因此：

- ❌ **不要**把链接发给任何人，包括室友、同学。
- ❌ **不要**在 Issue、群聊、截图里暴露你的链接或 openid。
- ❌ **不要**分享**已经填好链接**的快捷指令。
- ✅ 想分享给同学时，**直接把本仓库的链接发给他**，让他导入后填自己的链接。

### 想自己重新分享这个快捷指令？

本快捷指令已经设置了导入问题（Import Questions）。按 Apple 的机制，分享时那个字段会被自动清空。但**强烈建议多加一道保险**：

1. 先复制一份快捷指令（长按 → **复制** / Duplicate）。
2. 在副本里把“文本”（Text）动作的内容改回占位文字。
3. 用副本生成 iCloud 链接。
4. 在另一台设备上打开链接检查，确认里面**没有**你的链接。

### 这个快捷指令会把我的数据发到哪里？

**只会发到学校的一卡通服务器** `dkykt.info.bit.edu.cn`，跟你在钉钉里打开一卡通时访问的是同一个地址。

- 没有任何第三方服务器；
- 不会收集、上传、记录你的任何信息；
- 作者也看不到你的链接、余额或付款码。

快捷指令的所有动作都是公开的，你可以在“快捷指令”app 里打开它逐一检查，也可以对照下面的[手动搭建](#-手动搭建进阶)部分自己搭一个。

### 如果链接不小心泄露了

openid 由学校系统生成，用户自己没法一键作废。可以试试：

1. 在钉钉里重新进入一卡通、重新复制链接，看看 openid 有没有变化；
2. 如果没变，建议联系学校**信息化部门**咨询如何重置；
3. 留意一卡通的消费记录，发现异常及时挂失。

---

## 🔧 工作原理

钉钉里的一卡通页面本质上是一个网页。这个快捷指令模拟了钉钉打开这个网页的过程：

```
① 从你粘贴的链接中提取 openid
        ↓
② 访问首页 openHomePage?openid=…
   → 服务器下发会话 Cookie（JSESSIONID）
        ↓
③ 带上 Cookie 和钉钉的 User-Agent，访问付款页 openVirtualcard?openid=…
   → 服务器返回包含二维码的 HTML 页面
        ↓
④ 用正则表达式从 HTML 中提取：
   · 二维码图片（base64 编码的 PNG）
   · 余额
        ↓
⑤ 把二维码和余额填进一个自定义的 HTML 页面
   （白底、放大、跟随深色模式）
        ↓
⑥ 调亮屏幕 → 用“快速查看”显示 → 关闭后恢复亮度
```

几个技术细节：

- **为什么要先访问首页？** 付款页需要会话 Cookie。“快捷指令”会自动保存第一次请求拿到的 Cookie，并在第二次请求时带上。
- **为什么要设置 `User-Agent: DingTalk`？** 学校服务器会检查请求是不是来自钉钉，不是的话不返回付款页。
- **为什么不直接显示图片，而是做一个 HTML 页面？** 直接用“快速查看”显示图片，码偏小，没有白边（扫码需要的“静区”），而且 iOS 会在右下角显示实况文本按钮挡住二维码。用 HTML 可以一次解决这些问题。
- **为什么要先改名成 `page.txt`？** “快捷指令”默认会把返回的 HTML 当成富文本渲染，导致标签里的图片数据丢失。改成 `.txt` 后缀，就能拿到原始的 HTML 源代码。

---

## 🛠 手动搭建（进阶）

如果你不想使用别人分享的快捷指令，或者想自己审查、修改，可以按下面的清单手动搭建。动作名使用英文界面的名称，中文界面请对照“快捷指令”app 里的中文名。

<details>
<summary><b>点击展开完整动作清单</b></summary>

```
── 配置 ──
Comment                          → 使用说明
Text                             → 你的完整一卡通链接（设置为 Import Question）
Match Text                       → openid=([^&#\s]+)  in Text
Get Group from Matched Text      → Group At Index 1
Set Variable                     → OPENID
If  OPENID  does not have any value
    Show Alert                   → "没有找到 openid"
    Stop This Shortcut
End If

── 获取页面 ──
Get Contents of URL              → https://dkykt.info.bit.edu.cn/home/openHomePage?openid=[OPENID]
                                    Method: GET
Get Contents of URL              → https://dkykt.info.bit.edu.cn/virtualcard/openVirtualcard?openid=[OPENID]&displayflag=1&id=1
                                    Method: GET
                                    Headers: User-Agent = DingTalk
Set Name                         → page.txt
Set Variable                     → PageHTML

── 余额 ──
Match Text                       → 余额[：:]\s*([0-9.]+)\s*元  in PageHTML
Get Group from Matched Text      → Group At Index 1
Set Variable                     → Balance

── 二维码 ──
Match Text                       → data:image/png;base64,([A-Za-z0-9+/=\s]+)  in PageHTML
Get Group from Matched Text      → Group At Index 1
Set Variable                     → B64
If  B64  does not have any value
    Show Alert                   → "获取付款码失败"
    Stop This Shortcut
End If
Replace Text                     → \s → (空)，Regular Expression 打开，in B64
Set Variable                     → B64clean

── 显示 ──
Text                             → HTML 模板（见下方），插入 B64clean 和 Balance
Set Name                         → 余额 [Balance] 元.html
Get Device Details               → Current Brightness
Set Variable                     → OldBrightness
Set Brightness                   → 100%
Quick Look                       → Renamed Item
Set Brightness                   → OldBrightness
```

**注意事项：**

- 快捷指令里有三组 `Match Text` + `Get Group from Matched Text`，务必确认每个 `Get Group` 的输入连的是**紧挨着它的那个** `Match Text`。
- 两个 `Get Contents of URL` 里的 openid 要用 **OPENID 变量**插入，不要手打。
- `Replace Text` 的替换内容留空即可（输入框里灰色的 “World” 只是占位提示）。
- 在 Mac 上输入正则时，注意系统可能把直引号自动替换成弯引号。

</details>

<details>
<summary><b>点击展开 HTML 模板</b></summary>

把下面的内容粘贴到 `Text` 动作中，然后把 `B64CLEAN_HERE` 和 `BALANCE_HERE` 分别替换为 **B64clean** 和 **Balance** 变量（右键 → Insert Variable）。

```html
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<style>
  html, body { margin: 0; height: 100%; background: #fff; }
  body {
    display: flex; flex-direction: column;
    align-items: center; justify-content: center;
    font-family: -apple-system, sans-serif;
  }
  img {
    width: 80vw; max-width: 480px;
    image-rendering: pixelated;
    padding: 8vw; background: #fff;
    border-radius: 12px;
  }
  p { margin: 16px 0 0; font-size: 22px; color: #333; }
  @media (prefers-color-scheme: dark) {
    html, body { background: #000; }
    p { color: #ddd; }
  }
</style>
</head>
<body>
  <img src="data:image/png;base64,B64CLEAN_HERE">
  <p>余额 BALANCE_HERE 元</p>
</body>
</html>
```

可调参数：

| 参数 | 作用 | 建议 |
|---|---|---|
| `width: 80vw` | 二维码占屏幕宽度的比例 | 可改为 `90vw` 使码更大 |
| `padding: 8vw` | 白边宽度（扫码所需的静区） | 不建议小于 `4vw` |
| `image-rendering: pixelated` | 放大时保持边缘锐利 | 建议保留 |
| `border-radius: 12px` | 白框圆角 | 纯装饰，可删除 |

</details>

## 🌐 网页版

除了 Apple 快捷指令，本项目还提供基于 Cloudflare Worker 的浏览器网页版：[点击使用网页版](https://pay.yanhekt.org)。无需安装 App 或导入快捷指令，打开网页、粘贴钉钉一卡通链接即可显示付款码和余额。网页版与快捷指令是两种独立的使用方式。

### 使用网页版

1. 在钉钉中打开 **“一卡通”**，点击右上角 **三个点（···）**，选择 **“复制链接”**。复制的是完整链接，不是单独的 `openid`。
2. 用浏览器打开 [点击使用网页版](https://pay.yanhekt.org)，将链接粘贴到 **“一卡通链接”** 输入框。可以点输入框旁的粘贴按钮；如果浏览器不允许读取剪贴板，请长按输入框并手动粘贴。
3. 如果页面显示 **“访问密钥”** 输入框，输入该 Worker 部署者提供的密钥。公共部署是否启用密钥由部署者决定；忘记或没有密钥时，请联系部署者。
4. 点击 **“显示付款码”**。页面会展示二维码、当前余额和更新时间；付款码约每 **55 秒**自动刷新，也可以点页面上的刷新按钮立即获取新码。付款时请使用页面当前显示的实时二维码，不要使用截图。
5. 点击返回按钮可回到输入页面。离开页面后，自动刷新会停止。

页面还提供可选的 **“记住链接”** 开关。开启后，链接以及（如适用）访问密钥会保存在当前浏览器的本地存储中，下次访问可直接使用；关闭开关会清除本设备浏览器中保存的链接和密钥。此设置不会让其他设备同步获得这些信息，但使用共享设备时不要开启。

### 分享付款码

想让信任的人临时用你的一卡通付款，又不想把一卡通链接交给对方，可以用网页版的 **“分享付款码”**（仅在部署者启用该功能时显示）。对方看不到你的 `openid`、一卡通链接和余额。

1. 在首页粘贴你的一卡通链接，点击 **“分享付款码”**。
2. 选择链接有效时间：5 分钟、**15 分钟（默认）**、30 分钟或 1 小时。默认只能显示 **1 个**付款码。
3. 点击 **“创建分享链接”**，会得到两个链接：
   - **分享链接**：发给对方。
   - **管理链接**：自己保留，不要发给对方。用它可以查看状态、随时停止分享；离开页面后无法找回。
4. 对方打开分享链接后，需要再点击 **“显示付款码”** 才会取码。**只打开链接不消耗次数，也不会开始计时**，因此聊天软件自动生成链接预览不会影响分享。请让对方到收银台前再点击。

> [!WARNING]
> 对方在有效期内可以用你的余额付款，本工具无法限制金额。请只分享给你信任的人。

**停止分享**：打开管理链接，点击 **“立即停止分享”**。

**更多选项**：

| 选项 | 说明 | 默认 |
|---|---|---|
| 链接有效时间 | 对方必须在这段时间内点击显示付款码 | 15 分钟 |
| 付款码个数 | 可选 1、2、3、5、10。多于 1 个时约每 55 秒自动换新，从第一个码开始，总时长约为“个数 × 1 分钟” | 1 |
| 对方付款后不再显示新码 | 仅在多于 1 个码时可选。换新码时如果发现余额低于第一次，就不再给出新码并结束分享。只想让对方付一次款时开启；如果要付多次，例如分别购买餐食和饮料，请保持关闭 | 关闭 |

分享会绑定到第一个成功取码的浏览器，换一个浏览器打开会提示已在使用。例如在微信里取码后再用 Safari 打开，就无法继续。

**需要了解的限制**：

- 静态存储的数据已加密，服务器不保存解密密钥；但对方打开链接时，服务器会在内存中短暂处理你的凭证。请只使用你信任的部署，最好自行部署。这**不是**端到端加密，也无法防范修改了代码的恶意部署者。
- 无法限制对方的消费金额。“对方付款后不再显示新码”要到下一次换新码时才能发现付款，无法阻止对方用已经显示的码再次付款。
- 停止分享后，已经显示的付款码在约一分钟内可能仍然有效。
- 如果对方点击后恰好断网，这个付款码可能已经计入次数却没有显示出来，需要重新创建分享。
- 分享结束后密文立即删除，不含凭证的状态记录在 24 小时后删除。但 Cloudflare 的 SQLite Durable Objects 支持恢复到过去 30 天内的任意时间点，部署者在技术上仍可能恢复已删除的密文；没有分享链接就无法解密。

### Worker 如何获取付款码

提交后，浏览器把完整链接发送给 Worker。Worker 会检查链接格式、域名和 `openid`，然后代表浏览器请求学校一卡通服务器：先访问首页取得会话 Cookie，再带着 Cookie 和钉钉的 `User-Agent` 请求付款页面。最后从学校返回的页面中解析二维码图片、付款码内容和余额，并返回给浏览器。Worker 对学校服务器请求设置了超时，并处理会话 Cookie 与重定向；它不会代替用户付款，也不会触发扣款，实际扣款只会在商户扫码后由学校系统处理。

### 隐私与安全

- 一卡通链接中的 `openid` 相当于凭证：拿到链接的人可能查看你的付款码并使用余额。不要把链接或 `openid` 发给他人、贴到 Issue、群聊或截图中。
- 在线使用时，完整链接会发送到 `pay.yanhekt.org` 对应的 Worker，再由它请求学校服务器。请只使用你信任的部署；如果不希望把凭证交给第三方托管的 Worker，可以按下方说明自行部署，或继续使用 Apple 快捷指令。
- 本仓库中的 Worker 代码不会记录链接、`openid`；除非你主动使用[分享付款码](#分享付款码)，也不会保存它们（分享时只临时保存加密后的 `openid`），也不会把姓名或卡号返回给浏览器。浏览器的 **“记住链接”** 是单独的本地功能，只有主动开启才会将链接（及可选密钥）保存在当前设备。
- Worker 默认不要求访问密钥。自行部署并向他人开放时，建议设置 `ACCESS_KEY`，避免未经授权的人调用会请求学校服务器的接口。访问密钥应使用 Cloudflare Secret 保存，不要写进源码或公开分享。
- 请求接口时优先使用 POST，避免把包含 `openid` 的完整链接放进地址栏、浏览器历史记录或代理访问日志。GET 方式仅适合你了解其隐私影响时使用。

### 自行部署 Worker

本仓库有两个版本，都需要一个 Cloudflare 账号：

| 方式 | 代码 | 需要命令行 | 功能 |
|---|---|---|---|
| 粘贴部署 | [`standalone/worker.js`](standalone/worker.js)，单文件 | 否 | 付款码、余额和 [HTTP API](#http-api)；没有分享功能，只做修复 |
| Wrangler 部署 | `src/`，完整网页应用 | 是 | 付款码、余额、分享付款码，以及后续新功能；不提供公开的 HTTP API |

#### 方式一：粘贴部署

1. 在 Cloudflare 控制台进入 **Workers & Pages → Create → Hello World**，创建并部署一个 Worker。
2. 打开 Worker 的代码编辑器，删除默认代码，将本仓库 [`standalone/worker.js`](standalone/worker.js) 的完整内容粘贴进去，再点 **Deploy**。
3. **建议设置访问密钥**：进入 **Settings → Variables and Secrets → Add**，类型选择 **Secret**，名称填写 `ACCESS_KEY`，值设置为足够长且不重复使用的密码，然后重新部署。启用后，网页会显示访问密钥输入框；API 请求需通过 `X-Access-Key` 请求头提供密钥。不要把密钥放在公开 URL 中。
4. 在 **Settings → Domains & Routes → Add → Custom domain** 绑定自己的域名。中国大陆网络通常无法访问 `workers.dev` 域名，因此需要使用自己的可访问域名。
5. 访问 `https://你的域名/health`。返回 `{"ok":true}` 表示 Worker 已启动；这只检查 Worker 是否在线，不会测试学校服务器或某个一卡通链接。

更新 Worker 时，用新版本 `standalone/worker.js` 替换已部署代码并重新 Deploy。

#### 方式二：Wrangler 部署（支持分享付款码）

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
| `placement` | 让 Worker 在香港（`aws:ap-east-1`）附近运行，离位于北京的学校服务器更近 |
| `keep_vars` | 保留在控制台设置的普通变量；Secret 类型的变量不受部署影响 |
| `workers_dev` | 关闭 `*.workers.dev` 地址。没有自定义域名、想先试用时可改为 `true` |
| `observability` | 关闭 Workers 日志 |
| `durable_objects`、`exports` | 分享功能所需的存储 |
| `assets` | 构建后的网页文件 |
| `secrets` | 必须设置的密钥 |

**已经用粘贴方式部署过？** 可以直接升级原来的 Worker，域名和密钥都会保留：

1. 把 `wrangler.json` 的 `name` 改成控制台里**完全相同**的名称，否则会新建一个 Worker。
2. 确认 `ACCESS_KEY` 的类型是 **Secret**。
3. 不要在配置里添加 `routes`，自定义域名继续在控制台管理。
4. 部署会覆盖线上代码和配置。如果在控制台里改过代码，请先备份；如果改过 `placement` 等设置，请同步到 `wrangler.json`。

升级后请继续使用 Wrangler 部署，不要再回到控制台粘贴代码。

自建部署的运行情况、域名可用性和访问密钥由部署者负责。

### HTTP API

> 以下 `/` 和数据接口由单文件版（`standalone/worker.js`）提供。完整版的 `/api/*` 只供本站页面使用，不允许跨域调用。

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

分享功能的路径（API 仅限本站页面同源调用，只接受 POST 和 JSON，请求体不超过 2 KB）：

| 路径 | 方法 | 请求体 | 用途 |
|---|---|---|---|
| `/s#<密钥>` | GET | 无 | 对方使用的页面。`#` 后的内容不会随页面请求发给服务器。 |
| `/m#<ID>.<管理令牌>` | GET | 无 | 分享者使用的管理页。 |
| `/api/share` | POST | `id`、`iv`、`ct`、`policy`、`manageHash` | 创建分享。设置了 `ACCESS_KEY` 时须带 `X-Access-Key` 请求头。`openid` 已在浏览器内加密。 |
| `/api/share/open` | POST | `secret` | 取码，不需要 `ACCESS_KEY`。返回 `ok`、`qr`、`fetchedAt`、`refreshAfter`、`sessionEndsAt`、`codesLeft`。 |
| `/api/share/status` | POST | `id`、`manageToken` | 查询状态、结束原因、时间和已显示个数。 |
| `/api/share/revoke` | POST | `id`、`manageToken` | 停止分享。 |

`policy` 的取值范围：`openWithin` 300–86400 秒，`sessionSeconds` 60–600 秒，`maxCodes` 1–10，`closeOnDrop` 为布尔值。

`/favicon.svg`、`/favicon.ico` 和 `/apple-touch-icon.png` 等路径提供网页图标，不需要提交一卡通链接。

#### POST 请求示例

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

### 常见错误与排查

| 错误 | 含义与处理 |
|---|---|
| `MISSING_LINK`、`INVALID_LINK`、`WRONG_HOST`、`MISSING_OPENID`、`INVALID_OPENID` | 输入不是完整的一卡通链接、链接域名不正确或没有有效 `openid`。回到钉钉重新复制完整链接，不要自行删改参数。 |
| `UNAUTHORIZED`（HTTP 401） | 此 Worker 已设置 `ACCESS_KEY`，但请求没有携带正确密钥。网页端向部署者获取；API 使用 `X-Access-Key` 请求头。 |
| `QR_NOT_FOUND`、`UPSTREAM_ERROR`（HTTP 502） | 学校页面结构变化、链接失效或学校服务器返回错误。先从钉钉重新复制链接；若仍失败，稍后再试。 |
| `UPSTREAM_UNREACHABLE`（HTTP 504） | Worker 在超时内无法连接学校服务器，通常是网络或上游服务暂时不可用；稍后重试。 |
| `QR_IMAGE_NOT_FOUND` | 学校页面未提供二维码图片。若响应中仍能取得付款码内容，可改用 `/code` 并自行生成二维码。 |
| `NOT_FOUND`、`METHOD_NOT_ALLOWED` | 请求路径不存在或 HTTP 方法不受支持；检查接口路径和上表中的方法。 |
| `SHARE_DISABLED`（HTTP 501） | 此部署没有启用分享功能，需要用 Wrangler 部署。 |
| `SHARE_NOT_FOUND`（HTTP 404） | 分享不存在、记录已清除，或管理链接不正确。 |
| `SHARE_EXPIRED`（HTTP 410） | 没有在有效时间内点击显示付款码。请重新创建分享。 |
| `SHARE_ENDED`、`SHARE_REVOKED`（HTTP 410） | 分享已结束（次数用完、到时间、余额减少或失败过多），或已被分享者停止。 |
| `SHARE_IN_USE`（HTTP 403） | 分享已在另一个浏览器中打开。请回到原来的浏览器。 |
| `SHARE_BUSY`（HTTP 409） | 正在取码或上次取码超时，稍等片刻再试。 |
| `SHARE_UPSTREAM_ERROR`（HTTP 502） | 暂时无法从学校服务器获取付款码，不消耗次数，可以重试。 |
| `SHARE_INVALID`（HTTP 422）、`INVALID_SHARE`（HTTP 400）、`SHARE_EXISTS`（HTTP 409） | 分享内容或参数不正确，请重新创建分享。 |
| `FORBIDDEN_ORIGIN`（HTTP 403） | 分享接口不允许跨域调用。 |

排查时请勿把真实一卡通链接、`openid`、付款码或访问密钥贴到 Issue 中。如问题持续存在，可以提交不含个人凭证的错误代码、HTTP 状态码和复现步骤。

---

## 🤖 安卓用户

安卓系统没有“快捷指令”app，但原理相同，可以用以下第三方 App 实现：

- **[HTTP Shortcuts](https://github.com/Waboodoo/HTTP-Shortcuts)**（免费开源，可在 F-Droid 下载）：最适合这个场景。
- **Tasker**、**MacroDroid**、**Automate**：通用自动化工具。

实现时注意：部分 App 不会自动在两次请求之间传递 Cookie，可能需要手动从第一个请求的 `Set-Cookie` 中提取 `JSESSIONID`，再加到第二个请求的 `Cookie` 请求头里。

欢迎贡献安卓版本的实现！

---

## 🤝 参与贡献

欢迎提交 Issue 和 Pull Request！

- 🐛 **报告问题**：请说明 iOS 版本、出错的步骤和提示内容。**请勿贴出你的链接、openid、二维码、姓名或卡号。**
- 💡 **功能建议**：欢迎提出改进想法。
- 📸 **提交截图**：务必先给二维码和个人信息打码。

---

## ⚠️ 免责声明

- 本项目是个人制作的**非官方**工具，与**北京理工大学**、**钉钉**及其关联方**均无关联**，也未获得其授权或认可。
- 本快捷指令仅用于方便用户查看**自己的**一卡通付款码，访问的是用户本人在钉钉中本来就能访问的页面。
- 学校系统可能随时更改，导致本工具失效。作者不保证其持续可用。
- 请妥善保管你的一卡通链接。**因链接泄露、使用不当或其他原因造成的任何损失，作者不承担责任。**
- 请遵守学校的相关规定。如果学校明确禁止此类用法，请停止使用。
- 使用本工具即表示你理解并接受上述风险。

---

## 📄 许可证

本项目采用 [MIT License](LICENSE) 开源。
