# 现有数据模型 · UML

整理的是 main 上的数据模型，截至 #16（店铺设置与法律页面）。术语沿用 [CONTEXT.md](../../CONTEXT.md)，存储的取舍见 [ADR 0005](../adr/0005-catalog-data-layout.md)（商品目录）、[ADR 0007](../adr/0007-cart-in-a-signed-cookie.md)（购物车）、[ADR 0008](../adr/0008-orders-and-checkout.md)（订单与结账）、[ADR 0011](../adr/0011-refund-events.md)（退款事件）、[ADR 0012](../adr/0012-order-cancellation-and-refund-failures.md)（取消订单与退款失败）、[ADR 0013](../adr/0013-store-settings-and-policy-pages.md)（店铺设置与政策页面）。

## 数据存在哪里

| 数据 | 存储 | 代码 |
| --- | --- | --- |
| 商品（含规格、照片的 key）、类别 | DynamoDB 单表，`PRODUCT`、`CATEGORY` 分区 | `catalog/infrastructure/dynamodb-*-repository.ts` |
| 订单（含订单行、顾客、发货、取消、退款失败） | DynamoDB 单表，`ORDER` 分区 | `ordering/infrastructure/dynamodb-order-repository.ts` |
| 购物车 | 签名 cookie `__Host-yi_cart`，服务器不保存 | `ordering/interface/cart-cookie.ts` |
| 店主会话、登录中的状态 | 签名 cookie `__Host-yi_admin_session`、`__Host-yi_admin_sign_in` | `identity/interface/*-cookie.ts` |
| 店主账号 | Cognito（只在登录时查询） | `identity/infrastructure/cognito-admin-identity.ts` |
| 照片文件 | S3 网站桶，`images/products/<UUID>.<扩展名>` | `catalog/infrastructure/s3-photo-storage.ts` |
| 店铺设置、政策页面 | DynamoDB 单表，`STORE` 分区 | `store/infrastructure/dynamodb-*-repository.ts` |
| 默认运费、店主通知的收件地址 | 部署配置（环境变量） | `store/infrastructure/store-config-from-env.ts` |
| 付款 | Stripe；订单只保存结账会话 id | `ordering/infrastructure/stripe-payments.ts` |

DynamoDB 只有一张表：键是 `pk`（分区）和 `sk`（排序），按需计费，没有二级索引，没有 TTL。

## 领域模型

### 共享内核

| 类型 | 形状 | 说明 |
| --- | --- | --- |
| `Money` | `{ yen }` | 日元整数，没有辅助单位 |
| `Locale` | `ja` \| `zh` \| `en` | 日语是默认语言 |
| `LocalizedText` | `{ ja, zh?, en? }` | 日语必填；其他语言缺失或空白时显示日语 |

### 商品目录

```mermaid
classDiagram
    direction LR

    class Product {
        <<aggregate>>
        +slug: string
        +status: ProductStatus
        +name: LocalizedText
        +description: LocalizedText
        +materials: LocalizedText 可选
        +dimensions: LocalizedText 可选
        +weight: LocalizedText 可选
        +care: LocalizedText 可选
        +categorySlug: string 可选
        +featured: boolean
        +listedAt: Date 可选
        +updatedAt: Date 可选
        +version: number
    }
    class Variant {
        +sku: string
        +label: LocalizedText
        +price: Money
        +onHandStock: number
        +reservedStock: number
    }
    class ProductPhoto {
        +key: string
        +alt: LocalizedText
    }
    class Category {
        <<aggregate>>
        +slug: string
        +name: LocalizedText
        +version: number
    }
    class ProductStatus {
        <<enumeration>>
        draft
        listed
        archived
    }

    Product "1" *-- "1..*" Variant : variants
    Product "1" *-- "0..*" ProductPhoto : photos，按店主的顺序
    Product "0..*" --> "0..1" Category : categorySlug
    Product ..> ProductStatus
```

- **商品**是聚合，规格和照片都在商品内部，随商品一起读写。商品按 slug 识别，slug 永远不变（URL 依赖它）。
- **规格**按 SKU 识别。SKU 在整个商品目录内唯一，含税价格最高 99,999,999 日元。可售数 = max(0, 在库数 − 锁定数)，不保存，每次计算。可售数 ≤ 2 时库存状态为 `low_stock`，0 时为 `sold_out`。
- **照片**只保存 S3 的 key 和多语言的替代文字；key 是随机 UUID，永远不指向别的内容。第一张是主照片。
- **类别**按 slug 识别，按店主排列的顺序显示。顺序保存在 DynamoDB item 的 `position` 上，领域对象里没有这个字段，仓储按它排好序后返回。
- 商品不删除：不再出售时归档。没有商品（任何状态）的类别可以删除。

### 订单与购物车

```mermaid
classDiagram
    direction LR

    class Order {
        <<aggregate>>
        +id: string 订单号
        +status: OrderStatus
        +locale: Locale
        +subtotal: Money
        +shipping: Money
        +total: Money
        +placedAt: Date
        +checkoutToken: string
        +checkoutSessionId: string 可选
        +paidAt: Date 可选
        +cancellation: CancellationOperation 可选
        +refunded: Money
        +refundFailures: RefundFailure[]
        +sentEmails: OrderEmail[]
        +version: number
    }
    class CancellationOperation {
        +startedAt: Date
        +unreturnedLines: StockLine[]
    }
    class StockLine {
        +productSlug: string
        +sku: string
        +quantity: number
    }
    class RefundFailure {
        +refundId: string
        +amount: Money
        +reason: RefundFailureReason
        +recordedAt: Date
        +ownerNotified: boolean
        +resolvedAt: Date 可选
    }
    class RefundFailureReason {
        <<enumeration>>
        lost_or_stolen_card
        expired_or_canceled_card
        charge_for_pending_refund_disputed
        insufficient_funds
        declined
        merchant_request
        unknown
    }
    class OrderLine {
        +productSlug: string
        +sku: string
        +productName: LocalizedText
        +variantLabel: LocalizedText
        +unitPrice: Money
        +quantity: number
    }
    class Customer {
        +email: string
        +phone: string 可选
    }
    class ShippingAddress {
        +name: string
        +postalCode: string
        +prefecture: string
        +city: string
        +line1: string
        +line2: string 可选
    }
    class Shipment {
        +carrier: Carrier
        +carrierName: string 仅 other
        +trackingNumber: string
        +shippedAt: Date
    }
    class OrderStatus {
        <<enumeration>>
        pending_payment
        paid
        expired
        shipped
        cancelled
    }
    class OrderEmail {
        <<enumeration>>
        order_confirmation
        new_order_notice
        shipping_notice
        cancellation_notice
    }
    class Carrier {
        <<enumeration>>
        yamato
        sagawa
        japan_post
        other
    }
    class Cart {
        <<cookie>>
        +lines: CartLine[]
        +checkoutOrder: string 可选
    }
    class CartLine {
        +productSlug: string
        +sku: string
        +quantity: number
        +seenPrice: Money
    }
    class Variant {
        <<商品目录>>
    }
    class CheckoutSession {
        <<Stripe>>
    }

    Order "1" *-- "1..*" OrderLine : lines，下单时的快照
    Order "1" *-- "0..1" Customer : 付款后才有
    Customer "1" *-- "1" ShippingAddress
    Order "1" *-- "0..1" Shipment : 发货后才有
    Order "1" *-- "0..1" CancellationOperation : 开始取消后才有
    CancellationOperation "1" *-- "0..*" StockLine : 没能退回库存的行
    Order "1" *-- "0..*" RefundFailure : 每笔失败的退款一条
    RefundFailure ..> RefundFailureReason
    Order ..> OrderStatus
    Order ..> OrderEmail
    Shipment ..> Carrier
    Order ..> CheckoutSession : checkoutSessionId
    OrderLine ..> Variant : productSlug + sku
    Cart "1" *-- "0..20" CartLine
    CartLine ..> Variant : productSlug + sku
    Cart ..> Order : checkoutOrder 订单号
```

- **订单**是聚合，在结账开始时创建。订单号是 `yyyyMMddHHmmss-XXXX`（日本时间加 4 个随机字符），同时也是订单的键，按下单时间排序。
- **订单行**是下单时的快照：商品名称、规格名称和含税单价都复制进订单，之后修改商品不影响订单。订单行用 `productSlug` + `sku` 指回规格，这只是字符串引用，没有外键；规格被删除后，引用就找不到了。
- **合计** = 小计 + 运费。其中消费税不保存，按合计计算：floor(合计 × 10 / 110)。
- `checkoutToken` 是付款页返回 URL 里的秘密，只有开始这次结账的顾客能查看订单页、取消结账。
- **顾客**没有账号。联系方式和收货地址来自付款页，只保存在订单上。
- `sentEmails` 记录已经发出的订单邮件，保证每封只发一次。退款失败通知不记在这里，而是记在每条失败的 `ownerNotified` 上。
- `refunded` 是已退款金额，按付款服务的报告记录（[ADR 0011](../adr/0011-refund-events.md)）：重复或迟到的退款报告不会让它变小；有退款失败时，按付款服务当时的数字记录，可能变小；订单取消时，至少记为合计。
- `cancellation` 在店主开始取消时写入，这时订单仍是 `paid`，但不能发货（取消中）。Stripe 拒绝退款时删掉它；取消完成后保留，记下没能退回库存的行（下单后规格被删除）。见 [ADR 0012](../adr/0012-order-cancellation-and-refund-failures.md)。
- `refundFailures` 每笔失败的退款按 `refundId` 只记一次。店主用其他方式退款后标记 `resolvedAt`；取消中的订单不能手动标记，取消完成时一起标记。
- **购物车**不在服务器上，只在签名 cookie 里，最多 20 行；行按 `productSlug` + `sku` 识别。`checkoutOrder` 是最近一次从这个购物车开始的结账的订单号，感谢页把已买的数量从购物车里去掉后删除。

### 身份与店铺设置

```mermaid
classDiagram
    direction LR

    class AdminSession {
        <<cookie>>
        +csrfToken: string
        +signedInAt: Date
        +lastActiveAt: Date
    }
    class Owner {
        +id: string Cognito sub
        +email: string
    }
    class PendingSignIn {
        <<cookie>>
        +state: string
        +returnTo: string
        +locale: Locale
        +startedAt: Date
    }
    class StoreSettings {
        +shippingRates: ShippingRates
        +contactEmail: string 可选
        +ownerNoticeLocale: Locale
        +tokushoho: TokushohoInfo
        +version: number
    }
    class TokushohoInfo {
        +sellerName: string
        +representative: string
        +address: string
        +phone: string
        +extraCharges: string
        +paymentMethods: string
        +paymentTiming: string
        +deliveryTiming: string
        +returns: string
    }
    class PolicyPage {
        +kind: privacy | terms | shipping-returns
        +body: LocalizedText Markdown
        +updatedAt: Date
        +version: number
    }
    class StoreConfig {
        <<部署配置>>
        +defaultShippingRates: ShippingRates
        +ownerNotificationEmail: string 可选
    }
    class ShippingRates {
        +fee: Money
        +freeShippingThreshold: Money
    }

    AdminSession "1" *-- "1" Owner
    StoreSettings "1" *-- "1" ShippingRates
    StoreSettings "1" *-- "1" TokushohoInfo
    StoreConfig "1" *-- "1" ShippingRates
```

- **店主会话**只保存在 cookie 里：闲置 2 小时或登录 12 小时后结束。`csrfToken` 是后台修改请求必须带的令牌。
- **登录中的状态**（`PendingSignIn`）保存 Cognito 必须带回来的 `state`，10 分钟内有效。
- **店铺设置**第一次保存之前没有 item，读取时用默认值（`version` 为 0）：运费 800 日元，满 20,000 日元免运费，通知用日语，其他为空。店主通知的收件地址在部署配置里，不在店铺设置里。
- **政策页面**只保存 Markdown，读取时渲染成安全的 HTML。没有 item 表示还没编写。

## DynamoDB 单表

| `pk` | `sk` | 一条 item 是 | 读取方式 |
| --- | --- | --- | --- |
| `PRODUCT` | 商品 slug | 一个商品，规格和照片都在里面 | 列表读整个分区；详情和购物车用 GetItem |
| `CATEGORY` | 类别 slug | 一个类别和它的排序位置 | 读整个分区，按 `position` 排序 |
| `ORDER` | 订单号 | 一个订单，订单行、顾客、发货、取消和退款失败都在里面 | 列表按 `sk` 倒序读整个分区；单个订单用强一致的 GetItem |
| `STORE` | `SETTINGS` | 全部店铺设置 | 强一致的 GetItem |
| `STORE` | `POLICY#privacy`、`POLICY#terms`、`POLICY#shipping-returns` | 一个政策页面，三种语言都在里面 | 强一致的 GetItem |

```mermaid
classDiagram
    direction LR

    class ProductItem {
        <<item>>
        +pk: PRODUCT
        +sk: 商品 slug
        +status: draft 或 listed 或 archived
        +name, description: LocalizedText
        +materials, dimensions, weight, care: 可选
        +categorySlug: string 可选
        +featured: boolean
        +listedAt: ISO 8601 可选
        +updatedAt: ISO 8601 可选
        +variants: VariantItem[]
        +photos: PhotoItem[] 旧 item 没有
        +version: number 旧 item 没有
    }
    class VariantItem {
        +sku: string
        +label: LocalizedText
        +priceYen: number
        +onHandStock: number
        +reservedStock: number
    }
    class PhotoItem {
        +key: string
        +alt: LocalizedText
    }
    class CategoryItem {
        <<item>>
        +pk: CATEGORY
        +sk: 类别 slug
        +name: LocalizedText
        +position: number
        +version: number 旧 item 没有
        +productJoins: number 可选
    }
    class OrderItem {
        <<item>>
        +pk: ORDER
        +sk: 订单号
        +status: OrderStatus
        +locale: Locale
        +lines: OrderLineItem[]
        +subtotalYen, shippingYen, totalYen: number
        +placedAt: ISO 8601
        +checkoutToken: string
        +checkoutSessionId: string 可选
        +customer: Customer 可选
        +paidAt: ISO 8601 可选
        +shipment: 可选，shippedAt 为 ISO 8601
        +cancellation: 可选，startedAt 为 ISO 8601，unreturnedLines
        +refundedYen: number 旧 item 没有
        +refundFailures: RefundFailureItem[] 旧 item 没有
        +sentEmails: OrderEmail[] 旧 item 没有
        +version: number
    }
    class RefundFailureItem {
        +refundId: string
        +amountYen: number
        +reason: RefundFailureReason
        +recordedAt: ISO 8601
        +ownerNotified: boolean
        +resolvedAt: ISO 8601 可选
    }
    class OrderLineItem {
        +productSlug: string
        +sku: string
        +productName: LocalizedText
        +variantLabel: LocalizedText
        +unitPriceYen: number
        +quantity: number
    }

    class StoreSettingsItem {
        <<item>>
        +pk: STORE
        +sk: SETTINGS
        +shippingFeeYen: number
        +freeShippingThresholdYen: number
        +contactEmail: string 可选
        +ownerNoticeLocale: Locale
        +tokushoho: TokushohoInfo
        +version: number
    }
    class PolicyPageItem {
        <<item>>
        +pk: STORE
        +sk: POLICY#种类
        +body: LocalizedText Markdown
        +updatedAt: ISO 8601
        +version: number
    }

    ProductItem "1" *-- "1..*" VariantItem
    ProductItem "1" *-- "0..*" PhotoItem
    OrderItem "1" *-- "1..*" OrderLineItem
    OrderItem "1" *-- "0..*" RefundFailureItem
```

**领域对象和 item 之间的转换**：
- `Money` 存成 `*Yen` 数字（`price` → `priceYen`，`total` → `totalYen`）；
- `Date` 存成 ISO 8601 字符串；
- 键存在 `sk` 里（`Product.slug`、`Category.slug`、`Order.id`）；
- 值为 undefined 的可选字段不写入 item。

**旧 item 缺少的字段**：
- `version`：商品和类别的旧 item 没有，读作 0；
- `productJoins`：类别 item 没有时读作 0；
- `photos`：读作空列表；
- `sentEmails`：读作空列表；
- `refundedYen`：读作 0；
- `refundFailures`：读作空列表。

### 读写方式

| 操作 | DynamoDB 调用 | 条件 |
| --- | --- | --- |
| 新建类别 | PutItem | `attribute_not_exists(pk)`，slug 不能重复 |
| 新建商品 | 一个事务：Put 商品 + 有类别时给类别 `ADD productJoins` | slug 不能重复；类别存在 |
| 修改商品（类别不变或改为无类别） | PutItem 整条 item | 版本号等于读到的值，或 item 没有版本号 |
| 修改类别名称 | UpdateItem `name` | 同上 |
| 把商品放进另一个类别 | 一个事务：Put 商品 + 给类别 `ADD productJoins` | 商品版本号；类别存在 |
| 删除类别 | 强一致读 `PRODUCT` 分区确认没有商品，再 DeleteItem（在事务里） | 类别版本号；`productJoins` 没有变 |
| 调整类别顺序 | 一个事务，每个类别 UpdateItem `position` | 每个类别的版本号 |
| 保存店铺设置、政策页面 | PutItem 整条 item | 第一次保存：`attribute_not_exists(pk)`；之后：版本号等于读到的值 |
| 开始结账 | 一个事务：Put 新订单 + Put 每个商品（锁定库存） | 订单号不存在；商品版本号 |
| 付款、付款页过期、取消结账 | 一个事务：Put 订单 + Put 每个商品 | 订单版本号；商品版本号 |
| 取消订单（全额退款确认后） | 一个事务：Put 订单 + Put 每个商品（退回库存） | 订单版本号；商品版本号 |
| 记录结账会话 id、发货、记邮件、开始或撤销取消、记已退款金额和退款失败、标记失败已处理 | PutItem 订单 | 订单版本号 |

每次写入都让版本号加一；条件不满足时，仓储返回 `stale`，事务返回 `conflict`，调用方重新读取后决定是否重试。一个事务最多 100 个写入，所以购物车最多 20 行。

## 状态

### 订单状态

```mermaid
stateDiagram-v2
    state "待付款 pending_payment" as PendingPayment
    state "已付款 paid" as Paid
    state "已过期 expired" as Expired
    state "已发货 shipped" as Shipped
    state "取消中（仍是 paid）" as Cancelling
    state "已取消 cancelled" as Cancelled

    [*] --> PendingPayment: 开始结账，锁定库存
    PendingPayment --> Paid: 付款事件，在库数和锁定数一起减
    PendingPayment --> Expired: 付款页过期或取消结账，释放锁定
    Paid --> Shipped: 店主发货
    Paid --> Cancelling: 店主开始取消，写入 cancellation
    Cancelling --> Paid: Stripe 拒绝退款，删掉 cancellation
    Cancelling --> Cancelled: 确认全额退款，库存退回在库数
```

- **取消中**不是单独的状态：订单仍是 `paid`，靠 `cancellation` 区分。取消中不能发货。退款还没确认时（处理中、付款服务的回答丢失、数据库写入失败）停在取消中，店主「继续取消」，不会重复退款。
- 退款事件和退款失败都不改变状态。只要订单存在，不管处于什么状态都会记录；在 Stripe 后台部分退款（如退货）的已发货订单仍是已发货。

### 商品状态

```mermaid
stateDiagram-v2
    state "草稿 draft" as Draft
    state "上架 listed" as Listed
    state "归档 archived" as Archived

    [*] --> Draft: 新建
    Draft --> Listed: 上架，第一次上架时记录 listedAt
    Listed --> Draft: 下架
    Draft --> Archived: 归档
    Listed --> Archived: 归档
    Archived --> Draft: 恢复
```

顾客只能看到已上架的商品。已经归档的商品再归档一次也算成功，商品保持不变。

## 库存数量的变化

| 时机 | 在库数 | 锁定数 | 和谁一起写入 |
| --- | --- | --- | --- |
| 开始结账 | 不变 | + 数量 | 新订单（同一个事务） |
| 付款 | − 数量 | − 数量 | 订单变为已付款 |
| 付款页过期、取消结账 | 不变 | − 数量 | 订单变为已过期 |
| 店主编辑商品 | 设为输入值，不能小于锁定数 | 不变 | 只写这个商品 |
| 发货 | 不变 | 不变 | 不涉及库存 |
| 店主取消（全额退款确认后） | + 数量 | 不变 | 订单变为已取消（同一个事务） |

- 锁定时，任何一个规格的可售数不够，整个结账就都不锁定。
- 释放、售出和退回时，找不到的商品或规格会被跳过；释放和售出时数量减到 0 为止，不会变成负数。取消时没能退回的行记在订单的 `cancellation.unreturnedLines` 上，后台会列出来。
- 有锁定数的规格不能删除。付款后锁定数归零，所以已付款订单的规格可以被店主删除。

## 当前的限制

- **跨聚合的引用都是字符串，没有外键：** `Product.categorySlug`、`OrderLine` 的 `productSlug` + `sku`、`Cart` 的行都是这样。
- **SKU 唯一只在应用层检查：** 保存商品时读整个 `PRODUCT` 分区来检查 SKU 是否重复，检查和写入不在同一个事务里，表里也没有保证唯一的 item。
- **列表都读整个分区：** 商品目录按不到 500 个商品的规模设计（ADR 0005）；订单列表还没有分页（ADR 0010）。
- **类别引用靠应用层和条件写入保证：** 保存商品时核对 `categorySlug`；把商品放进类别时在同一事务里更新类别的 `productJoins`，删除类别时以它为条件（ADR 0005）。
- **订单从不删除：** 表没有 TTL，已过期的订单一直留在表里。
