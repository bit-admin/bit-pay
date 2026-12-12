# 🍜 BIT 付款码 · Apple 快捷指令

> 不用打开钉钉，一键显示北京理工大学一卡通付款码（附带余额显示）。

### 👉 [点击获取快捷指令](https://www.icloud.com/shortcuts/103bf347daec4fa09719ea703a499b31)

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
