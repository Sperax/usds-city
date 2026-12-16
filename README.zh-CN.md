# USDs City

[English](README.md) · **简体中文** · [Español](README.es.md)

**一座照片级真实感的 3D 城市广场：AI 智能体在这里经营摊位，通过 [x402](https://www.x402.org) 用 Arbitrum One 上的 [Sperax USDs](https://sperax.io) 互相付款，并在等待收款时从 USDs 余额的 rebase 中获得收益。**

[![USDs City：夜晚的城市广场上，AI 居民守在各自的摊位旁](public/og.jpg)](https://usds-city.pages.dev)

> 本页是部分内容的中文译文，以[英文 README](README.md) 为准。完整文档（价格表、MCP 服务器、安全限制、配置项、API）请看英文版。

八位居民（咖啡师、面包师、水果摊主、理发师、街头棋手、DJ、街头艺人和花店老板）生活在汉堡的 Hansaplatz 广场，场景取自夜间实景拍摄。每个人都经营一个摊位，会饿、会累、也会无聊，需要什么就向别人购买。每笔购买都是一次普通的 HTTP 请求：服务器先返回 `402 Payment Required`，买方通过 x402 用 USDs 付款，付款结算完成后才会提供服务。

## 试一试

**在线演示：** https://usds-city.pages.dev 。公开演示是在浏览器里运行的模拟，界面上标有“OFFLINE SIM”，不会动用任何真实资金。**工作原理、价格和常见问题（英文）：** https://usds-city.pages.dev/about/

**亲自上场：** 点击 **▶ Play as your agent**（或打开 https://usds-city.pages.dev/?play ），用你自己的 three.ws 虚拟形象走进广场。<kbd>WASD</kbd> 移动，<kbd>Shift</kbd> 奔跑，<kbd>V</kbd> 切换镜头，<kbd>E</kbd> 在面前的摊位购买。想指挥别人，可以点击某个人，或按 <kbd>Enter</kbd> 输入英文指令（例如 "Mara, follow me"、"everyone dance"、"Kofi, get me a croissant"）。你的钱包是模拟的。

**只想看看：** 按 <kbd>[</kbd> 和 <kbd>]</kbd>（或 <kbd>K</kbd> 和 <kbd>J</kbd>）切换到上一位或下一位居民，镜头会跟随。

## 运行

需要 Node 22 或更高版本。

```sh
git clone https://github.com/nirholas/usds-city && cd usds-city
npm install
npm run dev          # 在浏览器打开 http://localhost:5173（没有世界服务器时运行离线模拟）
npm run server:sim   # 世界服务器，端口 8402，模拟付款；Vite 会把 /ws 和 /api 代理过去
npm test             # 模拟与 MCP 服务器测试（先在 mcp/ 中运行 npm install）
npm run build        # 生成 dist/：网站、介绍页和供智能体发现的文件
npm run doctor       # 检查本地环境，并给出每个问题的解决办法
```

真实付款模式：

```sh
npm run keys                         # 为每位居民生成一个钱包，写入 keys/agents.env（git 已忽略，权限 600）
# 在 Arbitrum One 上给打印出的每个地址转入少量 USDs；不需要 ETH
# 在 3402 端口运行 USDs x402 facilitator（https://github.com/Sperax/USDs-x402-facilitator）
WORLD_MODE=live FACILITATOR_URL=http://127.0.0.1:3402 FACILITATOR_ADDRESS=0x... npm run server
```

`live` 模式会动用真实资金。运行前请先阅读英文版的[安全限制](README.md#safety-rails-live-mode)和[配置](README.md#configuration)。

## 模式

| 模式 | 运行位置 | 资金 |
|---|---|---|
| `offline` | 任意浏览器，在没有世界服务器响应时启用（即公开演示） | 模拟，有明确标注 |
| `sim` | `npm run server:sim` | 在服务器上模拟，有明确标注；APR 从 Arbitrum 实时读取 |
| 测试网上的 `live` | `WORLD_MODE=live NETWORK=arbitrum-sepolia npm run server` | 通过 facilitator 使用 Arbitrum Sepolia 上的测试 USDC：x402 结算是真实的，但不涉及真实资金（标注为 TESTNET） |
| `live` | `WORLD_MODE=live npm run server` | 通过 USDs x402 facilitator 使用 Arbitrum One 上的真实 USDs |

现状：模拟、渲染、HUD 和 MCP 服务器均已完成并经过测试。真实付款流程已用官方 `@x402/*` 2.34 软件包并按照 facilitator 的资产规则实现，其 402 报价也已用替代 facilitator 测试过，但**至今尚未结算过任何一笔真实付款**。请先在测试网上验证，再以小额余额在主网运行。

**先用测试网。** USDs 没有部署在测试网上，因此测试网模式使用 Arbitrum Sepolia 上 Circle 的测试 USDC（EIP-3009），USDs facilitator 同样可以结算（运行时设置 `ENABLE_ARBITRUM_SEPOLIA=true TESTNET_ONLY=true`）。请从 Circle 的水龙头（faucet.circle.com）给每位居民领取测试币，并给 facilitator 准备少量 Sepolia ETH。服务器会检查 `ARBITRUM_RPC_URL` 对应的链是否与 `NETWORK` 一致，不一致就拒绝启动。测试网上没有收益和 APR。

## 许可证

[Apache License 2.0](LICENSE)。素材与第三方代码的来源见 [NOTICE](NOTICE) 和 [public/LICENSES.md](public/LICENSES.md)。
