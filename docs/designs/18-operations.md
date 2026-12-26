# Issue #18：告警、预算与日志设计

[Issue #18](https://github.com/alphaouyang2026/yijewelryjp-ec-site/issues/18) · 父 issue [#1](https://github.com/alphaouyang2026/yijewelryjp-ec-site/issues/1)

三件事：API 的日志改为结构化 JSON，能按订单号查；出错时发邮件给店主；AWS 费用超出预算时也发邮件。

## 现状

- API 用 `console.warn` / `console.error` 记日志，大多带 `orderId`，但只记异常。一个正常的订单（下单、付款、发货）在日志里没有任何记录，所以还做不到“追查任何一个订单发生了什么”。
- Lambda 的日志是文本格式，`orderId` 混在文字里，不能当字段查询。
- 日志里可能出现顾客资料：
  - 没有自定义域名时，`consoleMailer` 把整封邮件写进日志，包括地址和电话；
  - 直接记录 `error` 对象时，SDK 错误的附加属性（例如 Stripe 的 `raw`）也会一起写出。
- 未处理的异常由 Hono 转成 500 返回，**Lambda 的 `Errors` 指标不会增加**。这个指标只反映超时、崩溃和启动失败，API 内部的异常要靠 5xx 告警和 webhook 告警发现。
- staging 和 production 在同一个 AWS 账号里，两个阶段都已部署，但都没有设置 `OWNER_NOTIFICATION_EMAIL`。

## 日志

### 格式

Lambda 改用原生的 JSON 日志格式（`LoggingFormat.JSON`），不引入 Powertools。运行时给每行加上时间、级别和请求 ID；只传一个对象给 `console` 时，对象原样放在 `message` 下，字段可以查询：

```json
{
  "timestamp": "2026-12-26T03:00:00.000Z",
  "level": "INFO",
  "requestId": "…",
  "message": { "event": "order_paid", "orderId": "20261226120000-7KQ3", "paymentEventId": "evt_…" }
}
```

### Logger 接口

共享内核增加 `Logger`，和 `Clock` 一样由入口注入，应用层和基础设施层不再直接用 `console`：

```ts
interface Logger {
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
}
type LogFields = { orderId?: string; error?: unknown; [field: string]: unknown };
```

- `event` 是固定的 snake_case 名称，不拼接变量，用来查询和建指标。
- 实现放在 `platform/`；测试注入记录在内存里的版本。
- ESLint 禁止 `packages/api/src` 的其他文件使用 `console`（本地入口和本地邮件替身除外）。

### 不写入顾客资料

- 字段只放 ID、状态、金额和种类。不记录订单对象、顾客对象、请求体，也不记录查询字符串（里面有结账令牌）。
- `error` 只取 `name`、`message`、`stack`、`code`、`type`、`statusCode`、`requestId` 和 `cause`，丢弃其他属性。
- `message`、`stack` 和其他文字字段里的邮箱换成 `[email]`。SES 沙盒的拒绝信息就带着收件人地址。
- Lambda 没有发件域名时，改用只记录 `email_not_sent`（不含内容和收件人）的邮件适配器。`consoleMailer` 只供本地使用。

### 记录哪些事件

| 级别 | 事件 |
| --- | --- |
| info | `order_placed`、`order_paid`、`order_expired`、`order_shipped`、`order_cancellation_started`、`order_cancelled`、`order_refund_recorded`、`order_refund_failed`、`order_refund_failures_resolved`、`order_email_sent`（带邮件种类） |
| warn | 现有的各条警告，改成事件名（退款结果未知、忽略的付款事件、店主登录失败等），加上 `order_refund_refused`（Stripe 拒绝退款，取消中止）和 `email_not_sent` |
| error | 现有的各条错误，加上 `payment_event_failed` 和 `request_failed` |

- 状态变化在事务提交成功后才记录。`order_expired` 带原因（付款页创建失败、顾客取消、付款页过期）。
- `request_failed` 由 `app.onError` 记录，代替 Hono 默认的输出：请求方法、路径（不含查询字符串）和错误；路径里有订单号时带上 `orderId`。响应仍是 500。

README 给出 Logs Insights 查询：

```text
fields @timestamp, level, message.event, @message
| filter message.orderId = "20261226120000-7KQ3"
| sort @timestamp asc
```

## webhook 处理失败的指标

下面的情况都记录 `payment_event_failed`，由 CloudWatch 指标过滤器（`{ $.message.event = "payment_event_failed" }`）计数：

| `reason` | 情况 | 响应 |
| --- | --- | --- |
| `exception` | 处理时抛出异常 | 500（不变） |
| `email_failed` | 邮件发送失败，等 Stripe 重投 | 503（不变） |
| `invalid_signature` | 带 `Stripe-Signature` 但校验不通过 | 400（不变） |
| `payment_not_applied` | 付款完成，但订单不存在或已过期 | 200（不变） |

- **`invalid_signature` 要告警：** 签名密钥填错时，所有付款都不会入账，这是最严重的故障，而 400 不算 5xx。不带签名头的请求是无关的扫描，不计数。有人故意伪造签名头会引来误报，代价只是一封邮件。
- **`payment_not_applied` 要告警：** 顾客付了钱却没有对应的订单，Stripe 又收到 200、不会重投，不告警就没人知道。其他不符合状态的事件照旧只记 warn。

不用 CloudWatch 的内嵌指标格式（EMF）：它要求字段在日志的最外层，和 Lambda 的 JSON 格式冲突。

## 告警

每个阶段一个 SNS 主题，订阅者是 `ALERT_EMAIL`。没有数据时都视为正常，恢复正常时不发邮件。

| 告警 | 条件 | 说明 |
| --- | --- | --- |
| Lambda 错误 | 5 分钟内 ≥ 1 次 | 超时、崩溃、启动失败（例如读不到机密） |
| API 5xx 比例 | 15 分钟内 5xx ≥ 3 次，且占请求的 5% 以上 | 网站流量小，只看比例的话，一次偶发错误就可能是 100% |
| webhook 处理失败 | 5 分钟内 ≥ 1 次 | 每次都可能关系到一笔付款 |

- 5xx 用 HTTP API 的 `5xx` 和 `Count` 指标计算。结账时 Stripe 不可用返回的 502 也算在内。
- 持续处于告警状态时，CloudWatch 只在进入时发一封，不会反复发。
- 主题不加密：告警内容没有顾客资料，而 CloudWatch 不能向用 AWS 托管密钥加密的主题发布。

## 预算

`AWS::Budgets::Budget`，月度，金额为美元，通知直接发到 `ALERT_EMAIL`：实际费用达到 80%、100%，或预计费用超过 100% 时发送。

预算统计**整个 AWS 账号**的费用。两个阶段在同一个账号里，所以只在 production 设置金额，否则同一件事会收到两封邮件。按阶段拆分需要另外启用成本分配标签，现在没有必要。

## 部署参数

| GitHub 环境变量 | 内容 |
| --- | --- |
| `ALERT_EMAIL` | 告警和预算邮件的收件地址。不设置时不创建主题和告警 |
| `MONTHLY_BUDGET_USD` | 月度预算（正数，美元）。不设置时不创建预算；设置了它却没有 `ALERT_EMAIL` 时，合成报错 |

`ALERT_EMAIL` 和 `OWNER_NOTIFICATION_EMAIL` 分开：前者是运维告警，后者是订单通知，同时也是发给顾客的邮件的回复地址。两者可以填同一个邮箱。

部署后，每个阶段的收件人要点一次 SNS 确认邮件里的链接，否则收不到告警。预算邮件不需要确认。

## 代码与测试

| 范围 | 改动 |
| --- | --- |
| API | `Logger` 接口和实现；各用例和适配器改用它并补上 info 事件；`app.onError`；webhook 失败的四种记录；不含内容的邮件适配器 |
| CDK | JSON 日志格式、指标过滤器、SNS 主题、三个告警、预算；`config.ts` 读取两个新参数 |
| workflow | `deploy.yml` 传入两个参数；`ci.yml` 带自定义域名的合成加上它们 |
| 文档 | ADR 0014（日志与告警）；README 写明参数、订阅确认、每个告警的含义和处理方法、按订单号查日志 |

API 测试（通过 HTTP 接口操作，检查注入的 Logger）：
- 一个订单从下单、付款到发货，以及取消退款，每一步都有带订单号的记录；
- 走完这些流程后，全部日志里没有顾客的姓名、地址、电话、邮箱和结账令牌；
- 四种 webhook 失败各记录一次 `payment_event_failed`；不带签名头的请求、重复投递和处理成功的事件不记录；
- 未处理的异常返回 500，记录 `request_failed`，不含查询字符串；
- 错误对象的附加属性和邮箱不会写进日志。

CDK 部分沿用现在的做法，由 CI 的 `cdk synth` 检查，不另设测试。告警能否送达，部署后在 staging 用 `aws cloudwatch set-alarm-state` 触发一次来确认。
