# Issue #15 取消订单与退款 · UML 设计

[设计提案](15-cancel-orders-and-refunds.md) · [Issue #15](https://github.com/alphaouyang2026/yijewelryjp-ec-site/issues/15) · [ADR 0011](../adr/0011-refund-events.md)

第一版由店主从后台继续未完成的取消。订单上的 `CancellationOperation` 是取消标记：订单仍为 `paid` 且带着它，就是取消进行中。它只保存开始时间和提交时未退回库存的行。退款进度每次向 Stripe 查询，不另存。退款后来失败时，订单的 `refundFailures` 按退款 ID 记录每笔失败，店主处理后标记为已处理。以下为设计图，类名表示 module 或 interface 的职责，代码可沿用现有 TypeScript 函数写法。

## 类图 · 职责与依赖

```mermaid
classDiagram
    direction LR
    class AdminOrderPage
    class AdminOrderRoutes {
        +cancel(orderNumber, version, locale)
        +resendCancellationNotice(orderNumber, locale)
        +resolveRefundFailures(orderNumber, version, locale)
    }
    class ResolveRefundFailures {
        +request(orderNumber, version) ResolveResult
    }
    class ShipOrder {
        +request(orderNumber, version, shipment)
    }
    class OrderCancellation {
        +request(orderNumber, version, locale) CancelResult
        +resendNotice(orderNumber, locale)
    }
    class PaymentEventRoutes
    class PaymentEventHandler {
        +handle(rawBody, headers)
    }
    class Order {
        +id: string
        +status: OrderStatus
        +version: number
        +checkoutSessionId: string
        +locale: Locale
        +total: Money
        +refunded: Money
        +sentEmails
        +recordRefund(amount) Order
        +recordRefundState(state, now) Order
    }
    class CancellationOperation {
        +startedAt
        +unreturnedLines
    }
    class RefundFailure {
        +refundId
        +amount: Money
        +reason
        +recordedAt
        +ownerNotified: boolean
        +resolvedAt
    }
    class OrderRepository {
        <<interface>>
        +byId(orderNumber) Order
        +updateIn(unitOfWork, order)
        +update(order)
    }
    class Payments {
        <<interface>>
        +refundInFull(checkoutSessionId, orderId, total) RefundResult
        +refundState(checkoutSessionId) RefundState
        +verifyEvent(rawBody, headers) PaymentEvent
    }
    class StripePayments
    class Stripe {
        <<external>>
    }
    class CatalogStock {
        +returnSoldStock(unitOfWork, quantities) UnreturnedLines
    }
    class Mailer {
        <<interface>>
        +send(email)
    }
    class UnitOfWork {
        <<interface>>
        +commit()
    }

    AdminOrderPage ..> AdminOrderRoutes
    AdminOrderRoutes ..> OrderCancellation
    AdminOrderRoutes ..> ShipOrder
    AdminOrderRoutes ..> ResolveRefundFailures
    ResolveRefundFailures ..> OrderRepository
    ShipOrder ..> OrderRepository
    OrderCancellation ..> OrderRepository
    OrderCancellation ..> Payments
    OrderCancellation ..> CatalogStock
    OrderCancellation ..> Mailer
    OrderCancellation ..> UnitOfWork
    OrderRepository ..> Order
    Order "1" *-- "0..1" CancellationOperation : 进行中或已完成的取消
    Order "1" *-- "0..*" RefundFailure : 按退款 ID 记录
    StripePayments ..|> Payments
    StripePayments ..> Stripe
    Stripe ..> PaymentEventRoutes : webhook
    PaymentEventRoutes ..> PaymentEventHandler
    PaymentEventHandler ..> Payments
    PaymentEventHandler ..> OrderRepository
    PaymentEventHandler ..> Order
    PaymentEventHandler ..> Mailer
```

序列图的参与者使用类图名称。`CancellationOperation` 随 `Order` 保存，作为消息中的数据传递。退款 adapter 核对 Stripe 的当前退款状态，订单模块决定何时取消与退库。只写订单的修改（写入和移除取消标记、记录邮件）用 `update`，以订单版本为条件。取消与退库一起写，每次尝试用一个新的 `UnitOfWork`，`updateIn` 和库存写入由 `commit()` 一次提交。

## 序列图 · 店主取消与发货竞争

```mermaid
sequenceDiagram
    actor Owner as 店主
    participant UI as AdminOrderPage
    participant Routes as AdminOrderRoutes
    participant Cancel as OrderCancellation
    participant Ship as ShipOrder
    participant Orders as OrderRepository
    participant Stock as CatalogStock
    participant Tx as UnitOfWork
    participant Pay as Payments
    participant Mail as Mailer

    Owner->>UI: 确认取消并退款
    UI->>Routes: POST cancellation，带 version 和 locale
    Routes->>Cancel: request(orderNumber, version, locale)
    Cancel->>Orders: byId(orderNumber)
    Orders-->>Cancel: Order，含状态、版本与取消标记
    break 订单不存在、版本过期或状态不允许
        Cancel-->>Routes: not_found、stale 或 invalid_status_transition
        Routes-->>UI: HTTP 404 或 409，按错误码提示
    end
    opt 订单上还没有取消标记
        Cancel->>Orders: update(Order 带 CancellationOperation)，以订单版本为条件，只写订单
        break 发货先提交或其他版本冲突
            Orders-->>Cancel: stale
            Cancel-->>Routes: stale
            Routes-->>UI: HTTP 409 stale_version
        end
        Orders-->>Cancel: 写入后的 Order
    end

    opt 另一个请求用最新订单版本尝试发货
        Routes->>Ship: request(orderNumber, version, shipment)
        Ship->>Orders: byId(orderNumber)
        Orders-->>Ship: Order，带取消标记
        Ship-->>Routes: invalid_status_transition（HTTP 409）
    end

    Cancel->>Pay: refundInFull(checkoutSessionId, orderId, total)
    alt fully_refunded
        loop 在本次请求内按限额重读并重试版本冲突
            Cancel->>Orders: byId(orderNumber)
            break 订单已是 cancelled，另一个请求已提交
                Cancel-->>Routes: cancelled，带通知状态
                Routes-->>UI: HTTP 200 cancelled
            end
            break 取消标记已不在（另一个请求因 Stripe 拒绝退款移除了它）
                Cancel-->>Routes: stale
                Routes-->>UI: HTTP 409 stale_version
            end
            break 订单上新增了退款失败记录
                Cancel-->>Routes: processing，不提交
                Routes-->>UI: HTTP 202，显示退款失败
            end
            Cancel->>Stock: returnSoldStock(Tx, order.lines)
            Stock-->>Cancel: 找不到商品或 SKU 的行
            Cancel->>Orders: updateIn(Tx, Order 置为 cancelled，写退款金额与未退回的行，未处理的退款失败写入处理时间)
            Cancel->>Tx: commit()，同时完成取消与退库
        end
        alt 提交成功或重读确认已提交
            Cancel->>Mail: send(订单语言的取消与退款通知)
            opt 发送成功
                Cancel->>Orders: update(Order)，记录 sentEmails，版本冲突时重读再写
            end
            Cancel-->>Routes: cancelled，带通知状态
            Routes-->>UI: HTTP 200 cancelled
        else 重试耗尽且提交未确认
            Cancel-->>Routes: processing
            Routes-->>UI: HTTP 202，显示继续取消
        end
    else processing
        Note over Cancel,Orders: 退款处理中或结果不明，保留取消标记
        Cancel-->>Routes: processing
        Routes-->>UI: HTTP 202，显示继续取消
    else refused
        loop 在限额内重读订单，处理版本冲突
            Cancel->>Orders: byId(orderNumber)
            Cancel->>Orders: update(Order 移除取消标记)，以订单版本为条件，订单仍为 paid
        end
        Cancel-->>Routes: refund_refused，重试用完仍未移除时返回 processing
        Routes-->>UI: HTTP 502，或 HTTP 202 等待继续处理
    end
```

事务重试时先读订单。订单已是 `cancelled` 说明另一个请求已经提交，跳过退库和状态写入。版本冲突由当前请求重读重试，只有超出重试预算或结果尚未确认时，才交给店主继续取消。

## 序列图 · 退款核对与创建

`refundInFull` 在 Stripe adapter 内部的处理。每次尝试都从列出退款开始，所以不需要保存操作 ID 或跨尝试的幂等键。

```mermaid
sequenceDiagram
    participant Cancel as OrderCancellation
    participant Pay as StripePayments
    participant Stripe

    Cancel->>Pay: refundInFull(checkoutSessionId, orderId, total)
    Pay->>Stripe: 读取 Checkout Session，取得原付款
    Pay->>Stripe: 按付款列出已有退款
    alt 读取时连不上、5xx 或限流
        Pay-->>Cancel: processing，下次重新列出退款核对
    else succeeded 的退款合计达到订单合计
        Pay-->>Cancel: fully_refunded
    else 有 pending 或 requires_action 的退款
        Pay-->>Cancel: processing
    else 不足，且没有处理中的退款
        Pay->>Stripe: 创建退款，不带 amount，用新幂等键，metadata 带订单号
        alt 创建成功
            Pay->>Stripe: 再次列出退款（期间可能有别的退款）
            Pay-->>Cancel: 按前两条判断，都不符合时返回 processing，不返回 refused
        else 明确拒绝（请求无效或卡被拒）
            Pay->>Stripe: 再次列出退款
            Pay-->>Cancel: 按前两条判断，都不符合时返回 refused
        else 密钥无效或权限不足
            Pay-->>Cancel: 抛出错误（HTTP 500）
        else 其他错误（超时、网络错误、5xx、限流等）
            Pay-->>Cancel: processing，下次重新列出退款核对
        end
    end
```

Stripe 只退剩余金额，剩余为零时拒绝新的退款，所以两个请求同时创建退款也不会多退。这依赖“`pending` 的退款也占用剩余可退金额”，要在测试模式确认。不成立时改用设计提案里的备选做法。[Stripe 幂等请求](https://docs.stripe.com/api/idempotent_requests) · [Stripe 创建退款](https://docs.stripe.com/api/refunds/create)

## 序列图 · 店主继续取消与重发通知

```mermaid
sequenceDiagram
    actor Owner as 店主
    participant UI as AdminOrderPage
    participant Routes as AdminOrderRoutes
    participant Cancel as OrderCancellation
    participant Orders as OrderRepository
    participant Mail as Mailer

    Owner->>UI: 从已刷新订单页操作
    alt 取消尚未完成
        UI->>Routes: POST cancellation，带最新版本
        Routes->>Cancel: request(orderNumber, version, locale)
        Cancel->>Orders: byId(orderNumber)
        Orders-->>Cancel: Order，带取消标记
        Note over Cancel,Orders: 跳过保存标记，从 refundInFull 开始，后续与第一张序列图相同
        Cancel-->>Routes: cancelled、processing 或 refund_refused
        Routes-->>UI: HTTP 200、202 或 502
    else 订单已取消，通知未发送
        UI->>Routes: POST cancellation-notice
        Routes->>Cancel: resendNotice(orderNumber, locale)
        Cancel->>Orders: byId(orderNumber)，检查 sentEmails
        opt 尚未记录发送成功
            Cancel->>Mail: send(订单语言的取消与退款通知)
            opt 发送成功
                Cancel->>Orders: update(Order)，记录 sentEmails，版本冲突时重读再写
            end
        end
        Cancel-->>Routes: 通知发送结果
        Routes-->>UI: 显示实际结果
    end
```

请求重入也可能来自双击或另一个后台会话。重复创建的退款由 Stripe 的剩余金额限制挡住，本地提交按订单版本和状态校验。

## 序列图 · 退款 webhook 与退款后来失败

```mermaid
sequenceDiagram
    participant Stripe
    participant Webhook as PaymentEventRoutes
    participant Handler as PaymentEventHandler
    participant Pay as StripePayments
    participant Orders as OrderRepository
    participant Order
    participant Mail as Mailer

    Stripe->>Webhook: charge.refunded 或 refund.failed，附带签名
    Webhook->>Handler: handle(rawBody, headers)
    Handler->>Pay: verifyEvent(rawBody, headers)
    opt refund.failed 的 Refund 没有订单号
        Pay->>Stripe: 读取 Refund 对应的 Charge，取 metadata 里的订单号
    end
    Pay-->>Handler: 已验签并转换的付款事件，或验签失败
    alt 验签失败
        Handler-->>Webhook: invalid_signature
        Webhook-->>Stripe: HTTP 400
    else 无关联订单，或订单不存在
        Handler-->>Webhook: 跳过
        Webhook-->>Stripe: HTTP 200
    else charge.refunded，订单没有退款失败记录
        loop 在限额内处理订单版本冲突
            Handler->>Orders: byId(orderNumber)
            Orders-->>Handler: Order
            Handler->>Order: recordRefund(amount_refunded)
            opt 金额大于已有累计值
                Handler->>Orders: update(Order)，以订单版本为条件
            end
        end
        Handler-->>Webhook: 已处理或无需更新
        Webhook-->>Stripe: HTTP 200，重试用完仍版本冲突时 5xx
    else refund.failed，或订单已有退款失败记录的 charge.refunded
        loop 在限额内处理订单版本冲突
            Handler->>Orders: byId(orderNumber)
            Orders-->>Handler: Order
            Handler->>Pay: refundState(checkoutSessionId)
            Pay->>Stripe: 按付款列出全部退款
            Pay-->>Handler: 未失败的退款合计、每笔失败的退款
            Handler->>Order: recordRefundState(state, now)
            opt 金额或失败记录有变化
                Handler->>Orders: update(Order)，以订单版本为条件
            end
        end
        loop 每条未通知店主、也未处理的失败记录
            Handler->>Mail: send(店主的退款失败通知)
            break 发送失败
                Handler-->>Webhook: 请求重投
                Webhook-->>Stripe: HTTP 503
            end
            Handler->>Orders: update(Order)，标记已通知
        end
        Handler-->>Webhook: 已处理
        Webhook-->>Stripe: HTTP 200，读取 Stripe 失败时 5xx
    end
```

`charge.refunded` 按 ADR 0011 更新累计金额，重复或较小的旧累计值跳过写入。退款失败以后金额会减少，取较大值的前提不成立，所以有失败记录的订单改为读取 Stripe 的退款列表，迟到或重投的旧通知不会把金额改回去。两条路径都保留订单状态与库存，不推进取消。没有设置店主通知地址时不发送，直接标记已通知。[ADR 0011](../adr/0011-refund-events.md) · [Stripe Refund 对象](https://docs.stripe.com/api/refunds/object)

## 店主处理退款失败

店主用其他方式退款，或在 Stripe 后台重新退款后，在订单页点“标记为已处理”。`ResolveRefundFailures` 读取订单，校验版本，给所有未处理的失败记录写入处理时间，以订单版本为条件写入。版本过期返回 `stale`，没有未处理的记录时不写入。订单状态、库存和已退款金额都不变。

订单在取消中时返回 `invalid_status_transition`，订单页也不显示这个按钮。这时店主应处理原因后继续取消，不要用其他方式退款，否则继续取消后顾客会拿到两次退款。取消提交时，成功的退款已达到合计，取消事务同时给之前的失败记录写入处理时间。

## 状态图 · 订单业务状态

```mermaid
stateDiagram-v2
    state "待付款 pending_payment" as PendingPayment
    state "已付款 paid" as Paid
    state "已过期 expired" as Expired
    state "已发货 shipped" as Shipped
    state "已取消 cancelled" as Cancelled

    [*] --> PendingPayment
    PendingPayment --> Paid: 确认付款，扣减在库数和锁定数
    PendingPayment --> Expired: 结账过期或取消结账
    Paid --> Shipped: 发货条件写成功，且没有取消标记
    Paid --> Cancelled: 全额退款已确认，取消与退库事务提交
    note right of Paid
        退款处理中时保持 paid。
        取消标记阻止发货。
    end note
    note right of Cancelled
        提交后退款才失败时保持 cancelled，
        记录失败并通知店主。
    end note
```

退款失败记录不改变订单状态，任何状态的订单都可能有，例如店主在 Stripe 后台给已发货订单做的部分退款失败了。

## 状态图 · 一条退款失败记录

```mermaid
stateDiagram-v2
    state "已记录，未通知店主" as Recorded
    state "已通知店主" as Notified
    state "已处理" as Resolved

    [*] --> Recorded: 读取 Stripe 退款列表时发现 failed 的退款
    Recorded --> Recorded: 通知发送失败，等 Stripe 重投
    Recorded --> Notified: 通知发送成功，或没有设置通知地址
    Recorded --> Resolved: 店主标记为已处理（订单不在取消中），或取消提交时
    Notified --> Resolved: 店主标记为已处理（订单不在取消中），或取消提交时
    Resolved --> [*]
```

同一笔退款只有一条记录，以退款 ID 区分。有未处理记录的订单在后台订单列表带“退款失败”标记，并总是出现在默认列表里。

## 状态图 · 一次取消操作

```mermaid
stateDiagram-v2
    state "取消中：订单 paid，带取消标记" as InProgress
    state "已取消，通知待发送" as NoticePending
    state "已取消，通知已发送" as Completed
    state "Stripe 拒绝退款：标记已移除，订单仍为 paid" as Refused

    [*] --> InProgress: 以订单版本为条件写入取消标记
    InProgress --> InProgress: 退款处理中、结果不明或提交未确认，等店主继续
    InProgress --> NoticePending: 全额退款已确认，取消与退库事务提交
    InProgress --> Refused: Stripe 明确拒绝，且没有成功或处理中的退款
    NoticePending --> NoticePending: 发送失败，等店主重发
    NoticePending --> Completed: 发送成功并记录 sentEmails
    Refused --> [*]
    Completed --> [*]
```

每个状态都能由订单状态、取消标记和 `sentEmails` 推出，不另存 `phase`。退款是否处理中，每次向 Stripe 查询。

## 规格缺失

不做临时规格保护。订单行的商品或 SKU 已不存在时照常退款，本地事务跳过这一行的退库，写进 `CancellationOperation` 的未退回库存的行，由店主在商品编辑里补录。退库的写入以商品版本为条件，读取商品和提交之间店主编辑了商品，事务就会冲突，重读后按最新的商品判断。[规格缺失时的规则](15-cancel-orders-and-refunds.md#规格缺失时的规则)
