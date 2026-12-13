# Issue #15：取消订单与退款设计

[Issue #15](https://github.com/alphaouyang2026/yijewelryjp-ec-site/issues/15) · [UML 设计](15-cancel-orders-and-refunds-uml.md) · 设计评审：[第一轮](../reviews/15-cancel-orders-and-refunds-design.md)、[第二轮](../reviews/15-cancel-orders-and-refunds-design-2.md)

店主确认一次即可取消已付款未发货的订单。成功时，款项全额退清，订单取消与退回在库数同一事务提交，之后按下单语言通知顾客。订单行的规格已被删除时照常退款，这一行不退库，记录下来由店主补录。第一版由店主在后台继续未完成的取消或重发通知，取消标记保存在订单上。这避免引入定时任务、独立任务表和执行租约。代价是进程中断后，订单可能要等店主继续操作才会完成。

退款后来失败时，订单记下失败并修正已退款金额，网站通知店主。店主用其他方式退款后，在后台标记为已处理；订单在取消中时例外，店主处理原因后继续取消，取消提交时自动标记为已处理（第 6 节）。订单状态和库存保持原值。

## 操作与结果

`OrderCancellation` 负责取消请求和继续取消。两种操作调用同一入口。后台订单视图提供取消标记、未退回库存的行、退款失败记录、通知结果和 `refundedYen`，页面据此显示取消、继续取消、重发通知和处理退款失败的入口。页面文字用当前页面语言，通知用 `order.locale`。

```ts
type CancelOrder = (command: {
  orderNumber: string;
  version: number;
  locale: Locale;
}) => Promise<
  | { outcome: 'cancelled'; order: AdminOrderView }
  | { outcome: 'processing'; order: AdminOrderView }
  | { outcome: 'not_found' }
  | { outcome: 'stale' }
  | { outcome: 'invalid_status_transition' }
  | { outcome: 'refund_refused' }
>;
```

| 路由或结果 | 行为 |
| --- | --- |
| `POST /api/admin/orders/:orderNumber/cancellation?locale=…` | 店主确认后提交 `{ version }`。继续取消时使用刷新后的版本，订单上已有的取消标记沿用。沿用店主会话和 CSRF 校验。 |
| `cancelled` → HTTP 200 | 取消和退库已经提交。未退回库存的行和通知状态单独展示。 |
| `processing` → HTTP 202 | 退款处理中、退款结果不明、读不到 Stripe 的退款、提交前发现新的退款失败，或本地提交尚未确认。页面显示处理中并保留“继续取消”。成功提示根据 `outcome` 判断。 |
| 拒绝或失败 | 不存在返回 404。版本过期或状态不允许返回 409。应用层 `stale` 由路由映射为 `stale_version`。Stripe 当场拒绝退款返回 502 和 `refund_refused`（和后来失败的退款失败不是一回事）。 |
| `POST /api/admin/orders/:orderNumber/cancellation-notice?locale=…` | 已取消订单的通知重发入口。根据发送结果显示提示。退款和退库已完成。 |
| `POST /api/admin/orders/:orderNumber/refund-failures/resolution?locale=…` | 店主处理退款失败后提交 `{ version }`，所有未处理的失败记录写入处理时间。不存在返回 404，版本过期返回 409 `stale_version`，取消中的订单返回 409 `invalid_status_transition`（继续取消，取消提交时自动处理，见第 6 节）。没有未处理的记录时什么都不改，返回 200。 |

## 取消流程

1. **先在订单上保存取消标记。** 首次只接受 `paid` 订单。以订单版本为条件写入 `CancellationOperation`，这个事务只写订单。发货同样按订单版本写入，并拒绝带取消标记的订单。发货先提交则取消事务冲突，返回 `stale`。取消先提交则重新读取后也不能发货。继续取消时订单上已有标记，跳过这一步。
2. **核对 Stripe，需要时才退款。** 调用 `Payments.refundInFull`，规则见下一节。结果有三种：
   - `fully_refunded`：进入第 3 步。
   - `processing`：退款处理中或结果不明。保留取消标记，返回 `processing`。
   - `refused`：Stripe 明确拒绝，而且没有成功或处理中的退款。以订单版本为条件移除取消标记，订单仍为 `paid`，库存保持原值，返回 `refund_refused`。移除时版本冲突就重读再试，仍未能确认移除时返回 `processing`。
3. **确认全额退款后提交本地事务。** 在同一个请求内重新读取订单和相关商品，在一个 Unit of Work 中：
   - 订单改为 `cancelled`；
   - 已退款金额记为订单合计，订单上已记录的金额更大时保留（取较大值，ADR 0011）；
   - 把订单数量加回在库数，锁定数保持原值；
   - 订单行的商品或 SKU 已不存在时，跳过这一行的退库，写进取消记录的未退回库存的行；
   - 订单上未处理的退款失败记录写入处理时间：成功的退款已达到合计，失败的金额已由新的退款补上（第 6 节）。已处理的记录保持原来的处理时间。

   订单和商品的写入都以版本为条件。遇到版本冲突时有限次重读并重试，例如 `charge.refunded` 刚更新了订单，或店主刚编辑了商品。重读发现订单已是 `cancelled`，说明另一个请求已经提交，直接返回 `cancelled`。重读发现取消标记已不在（另一个请求因 Stripe 拒绝退款移除了它），返回 `stale`。重读发现订单上新增了退款失败记录，不提交，返回 `processing`，页面显示退款失败。提交结果未知时重读订单判断是否已提交。重试耗尽且结果仍未明时返回 `processing`。
4. **提交后发通知。** 使用 `sentEmails` 记录 `cancellation_notice`。发送失败时显示“通知未发送”，店主可重发。写入记录遇到版本冲突时（例如 `charge.refunded` 同时更新了订单）重读再写，有限次；仍写不进去时记录日志，之后可能重发，沿用现有的至少一次模式。发货通知和付款后的两封邮件也改用同样的写法（[sent-emails.ts](../../packages/api/src/ordering/application/sent-emails.ts)）。

刷新页面能看到进行中的取消，点击“继续取消”从第 2 步重新开始。每次都先列出 Stripe 上已有的退款，所以重来不会重复退款。双击或另一个后台会话的重复请求：首次取消时第二个请求因版本过期被拒绝；继续取消时重复创建的退款由 Stripe 的剩余金额限制挡住，本地提交按订单状态和版本识别。已取消订单上的新取消请求按状态拒绝，通知由独立的重发入口处理。

## Payments 与退款核对

`refundInFull({ checkoutSessionId, orderId, total })` 返回 `fully_refunded`、`processing` 或 `refused`。Stripe ID 解析、退款查询和错误分类集中在 adapter。Adapter 通过 Checkout Session 找到原付款，核对币种，然后每次都按下面的顺序处理：

1. 按付款列出已有的退款。读取时 Stripe 连不上、返回 5xx 或限流：返回 `processing`，下次从第 1 步重新核对。密钥无效或权限不足时抛出错误（HTTP 500），重试也没有用。
2. 状态为 `succeeded` 的退款合计已达到订单合计：返回 `fully_refunded`，不再创建退款。
3. 有 `pending` 或 `requires_action` 的退款：返回 `processing`。
4. 不足且没有处理中的退款：不带 `amount` 创建退款，让 Stripe 退剩余的全部金额，metadata 带订单号，方便在 Stripe 后台查找，也让退款失败的通知能直接找到订单。
   - 创建成功：再列一次退款，按第 2、3 条判断，都不符合时返回 `processing`。已经有了一笔退款，不能说 Stripe 拒绝；而第 1 步之后可能有别的退款（例如店主在 Stripe 后台退了一部分），这笔只退了剩下的部分，只看它会误判为不足。
   - Stripe 明确拒绝（请求无效或卡被拒，`StripeInvalidRequestError`、`StripeCardError`）：再列一次退款，按第 2、3 条判断，都不符合时返回 `refused`。
   - 密钥无效或权限不足：抛出错误（HTTP 500）。
   - 其他错误（超时、网络错误、5xx、限流等）：结果不明，返回 `processing`，下次从第 1 步重新核对。

`failed` 的退款不计入任何一条，所以之前失败过的退款不会被当成已退清。

已有部分退款时，例如店主先在 Stripe 后台退了一部分，取消会补退剩余金额。这是本文采用的规则，需写进 Issue #15 的规格。

**不使用跨尝试的固定幂等键。** 创建退款时每次用新的幂等键，只用来处理这一次请求内部的网络重发。Stripe v1 会保存同一个键第一次请求的响应，包括 500，并在至少 24 小时内对同一个键返回这个响应。如果“继续取消”沿用同一个键，一次 500 之后会一直拿到同一个 500。Stripe 的建议是：500 的结果不确定，先查询相关对象，确认原请求是否生效。第 1 步每次列出退款，做的就是这件事。[Stripe 幂等请求](https://docs.stripe.com/api/idempotent_requests) · [Stripe 错误处理](https://docs.stripe.com/error-low-level)

不会多退靠两点：
- 每次都先看已有退款，已退清或有处理中的退款时不再创建；
- 不带金额时 Stripe 只退剩余金额，剩余为零时拒绝新的退款。[Stripe 创建退款](https://docs.stripe.com/api/refunds/create)

`refundState({ checkoutSessionId })` 是只读查询，供退款失败的处理使用，见下文。它用同一个退款列表，返回未失败的退款合计（状态不是 `failed` 或 `canceled` 的退款）和每笔 `failed` 退款的 ID、金额与失败原因。

**实现前在 Stripe 测试模式确认：**
1. 不带 `amount` 时，退的是剩余的全部金额，包括已有部分退款的情况；
2. `pending` 的退款也占用剩余可退金额，这时再创建退款会被拒绝。两个“继续取消”同时创建退款时，靠这一点防止多退；
3. 用会让退款失败的测试卡 `4000000000005126`（`pm_card_refundFail`）付款并退款：退款先显示 `succeeded`，几分钟后变为 `failed` 并发送 `refund.failed`。同时对照 `refundState` 的合计和 Charge 的 `amount_refunded`，确认没有失败时两者一致。[Stripe 测试退款](https://docs.stripe.com/testing#refunds)

第 2 条不成立时改用备选做法：首次创建前把退款金额和幂等键存进取消记录，之后每次用同一个键、同一个金额提交，并另行设计同一个键返回 500 时的处理。

## 退款通知

`charge.refunded` 沿用 ADR 0011，按订单版本保存 Stripe 报告的最大累计退款金额。重复、乱序通知沿用同一规则。它只更新退款金额，订单状态和库存保持原值。取消流程写入的金额也取较大值，两边不会重复计算，取消流程也不依赖这个通知。订单上有退款失败记录时，改按下一节的方式处理。[ADR 0011](../adr/0011-refund-events.md)

## 退款后来失败

卡的退款可能先显示 `succeeded`，之后变为 `failed`。`pending` 的退款也可能失败，例如 Stripe 余额不足超过 45 天。失败后这笔钱退回店铺的 Stripe 余额，Stripe 文档要求商家用其他方式把钱退给顾客。Stripe 这时发送 `refund.failed`，事件的对象是 Refund。[Stripe 退款](https://docs.stripe.com/refunds) · [Refund 对象](https://docs.stripe.com/api/refunds/object)

失败原因（`failure_reason`）有：`lost_or_stolen_card`、`expired_or_canceled_card`、`charge_for_pending_refund_disputed`、`insufficient_funds`、`declined`、`merchant_request`、`unknown`。后台按这些值显示日、中、英文案，不认识的值按 `unknown` 显示。

### 1. 找到订单

Refund 只带 `charge` 和 `payment_intent` 的 ID，不带订单的 metadata。Stripe adapter 在 `verifyEvent` 里按下面的顺序取订单号：
- 取消流程创建的退款，metadata 带订单号，直接使用；
- 店主在 Stripe 后台创建的退款没有订单号，adapter 读取 Refund 对应的 Charge，用 `charge.metadata.orderId`，和 ADR 0011 是同一个来源；
- 两处都没有订单号：按“其他事件”处理，返回 200。订单不存在时记录日志后忽略，也返回 200。

读取 Charge 失败时返回 5xx，Stripe 稍后重投。

### 2. 按 Stripe 的当前退款记录更新订单

不使用事件里的单笔退款，而是先读订单，再调用 `refundState` 读取这笔付款的全部退款，然后用 `recordRefundState` 更新订单：
- 已退款金额改为未失败的退款合计。金额可能减少，不再取较大值。
- 每笔 `failed` 的退款按退款 ID 记进订单的 `refundFailures`：金额、失败原因、记录时间。已记录的跳过，所以重复投递和乱序都不会重复记录。
- 没有变化时不写入。写入以订单版本为条件，冲突时重读订单和 Stripe。

Stripe 文档没有说明退款失败后 Charge 的 `amount_refunded` 会不会减少。按退款列表计算，就不依赖这一点。

### 3. 有失败记录的订单，`charge.refunded` 也读取 Stripe

ADR 0011 取较大值，前提是金额只增不减。退款失败后这个前提不成立：迟到或重投的旧 `charge.refunded` 会把金额改回失败前的值。所以订单上有失败记录时，`charge.refunded` 也按第 2 步读取 `refundState` 后写入。没有失败记录的订单照旧，不调用 API。实现时新增 ADR 0012 记录这条规则，并更新 ADR 0011 的“已知限制”。

### 4. 通知店主

每条未处理的失败记录发一封店主通知，沿用新订单通知的收件地址（`OWNER_NOTIFICATION_EMAIL`）和日文。内容有订单号、金额、失败原因、顾客的联系方式和该做的事：一般是用其他方式退款后标记为已处理；订单在取消中时，是处理原因后继续取消，并提醒不要用其他方式退款（见第 6 节）。发送成功后在这条记录上标记已通知。已处理的记录不再通知。没有设置收件地址时不发送，也标记已通知，和新订单通知一样。发送失败时 webhook 返回 503，Stripe 重投时补发，沿用 ADR 0009 的做法。顾客不会自动收到邮件，由店主联系。

### 5. 后台显示与店主处理

- 订单页显示每条失败记录：金额、失败原因、记录时间、是否已处理，以及该做的事：一般是“请用其他方式退款给顾客”；订单在取消中时，是“处理原因后继续取消，不要用其他方式退款”（见第 6 节）。
- 订单列表：有未处理失败记录的订单带“退款失败”标记。默认列表（店主需要处理的订单）总是包含这些订单，不论订单状态。
- 店主用其他方式退款，或在 Stripe 后台重新退款后，点“标记为已处理”，所有未处理的记录写入处理时间。取消中的订单不显示这个按钮，接口返回 409 `invalid_status_transition`。
- 已退款金额只反映 Stripe 上的退款。店主用银行转账等方式退的钱不记入。

### 6. 与取消流程的关系

- **取消提交之前退款失败：** `refundInFull` 不计入失败的退款。订单页显示失败原因，店主处理原因后点“继续取消”，会创建一笔新的退款。例如余额不足时，先给 Stripe 余额充值。
  - 所以订单页和店主通知都叫店主处理原因后继续取消，并提醒不要用其他方式退款。如果店主先用其他方式退了款，再继续取消，顾客会拿到两次退款；Stripe 拒绝新的退款的话，取消标记被移除，订单又能发货。
  - 取消中的订单不能把失败标记为已处理（订单页不显示按钮，接口返回 409 `invalid_status_transition`）。
  - 取消提交时，成功的退款已达到合计，之前失败的金额已由新的退款补上。取消的事务同时把这些失败记录标记为已处理，订单列表不再显示“退款失败”标记。
- **取消提交的同时退款失败：** 取消事务重读订单时发现新的失败记录，不提交，返回 `processing`。
- **取消提交之后退款失败：** 订单保持 `cancelled`，库存不变，按上面的方式记录、通知和处理。

**已知限制：** 取消提交之前退款失败，而且无法再通过 Stripe 退款时（例如卡已注销，或顾客在退款处理中发起了争议），第一版没有“用其他方式退款后取消订单”的操作。订单停在取消中，不能发货。这只在退款先停在处理中、之后失败时出现。需要时另开 issue。

## 规格缺失时的规则

规格缺失不挡退款。退款是顾客的钱，不应该因为店里的商品数据被挡住。

- 商品不会被删除，只会归档，slug 也不会变。会缺失的只有店主在商品编辑里删除的 SKU：`reviseProduct` 只阻止删除有锁定数的规格，已售出的规格可以删除。
- 判定条件是“订单行的商品或 SKU 已不存在”。历史订单只用 `productSlug` 和 `sku` 关联规格，同一商品里 SKU 删除后又被复用，从数据上无法识别，按现存的规格退库。
- 本地事务跳过这一行的退库，写进取消记录的未退回库存的行。后台订单页显示这些行，店主在商品编辑里补录在库数。
- 不需要临时规格保护。退库的写入以商品版本为条件，读取商品和提交之间店主编辑了商品，事务就会冲突，重读后按最新的商品判断。

## 代码与测试

| 范围 | 改动 |
| --- | --- |
| 订单应用与持久化 | 新增 `ordering/application/cancel-order.ts`，扩展订单领域模型（`CancellationOperation`、`refundFailures`、`recordRefundState`）、订单仓储、后台路由与视图。发货用例拒绝带取消标记的订单。新增标记退款失败已处理的用例。后台订单列表的摘要增加“有未处理的退款失败”，默认列表包含这些订单。 |
| 付款事件 | [付款事件处理](../../packages/api/src/ordering/application/payment-events.ts)增加 `refund_failed`。有失败记录的订单，`payment_refunded` 改为读取 `refundState`。发送店主的退款失败通知。 |
| 商品目录 | 商品应用层新增退回已售数量的操作：在库数加回，锁定数保持原值，写入以商品版本为条件，返回找不到商品或 SKU 的行。商品编辑规则不变。 |
| Payments | 新增 `refundInFull` 和 `refundState`，`verifyEvent` 转换 `refund.failed`。扩展 interface 及三个实现，包括 [Stripe adapter](../../packages/api/src/ordering/infrastructure/stripe-payments.ts)、[测试 adapter](../../packages/api/test/support/in-memory-payments.ts) 和 [本地开发 adapter](../../packages/api/src/ordering/infrastructure/dev-payments.ts)。本地替身没有真实付款，`refundInFull` 返回 `refused`。 |
| 后台和邮件 | 订单页展示确认、处理中、Stripe 拒绝退款、退款金额、未退回库存的行与邮件重发，以及退款失败记录和“标记为已处理”。订单列表显示“退款失败”标记。扩展后台共用的 [useAdminChanges](../../packages/web/src/adminChanges.ts#L25)：原来所有 2xx 都显示成功，现在 202 显示处理中，502 `refund_refused` 显示 Stripe 拒绝了退款，两者都重新加载订单。增加日、中、英文案、按下单语言发送的取消与退款邮件，以及日文的店主退款失败通知。 |
| 文档与部署 | 新增 ADR 0012，更新 ADR 0011 的已知限制。Stripe 的 webhook 端点加上 `refund.failed`（staging 和 production），README 的部署说明和本地 `stripe listen --events` 同步更新。 |

HTTP 集成测试覆盖取消与发货竞争、Stripe 拒绝退款、`pending`、已有部分退款、重复请求、规格缺失时跳过退库、退款通知与取消提交的版本冲突及通知重发。退款后来失败另外覆盖：
- 退款 metadata 带订单号，和不带订单号时读取 Charge 找到订单（Stripe adapter 测试，用 `Stripe.createFetchHttpClient` 换掉 HTTP 层）；
- `refund.failed` 重复投递只记录一次；
- 有失败记录后，迟到的旧 `charge.refunded` 不会把金额改回去；
- 取消提交前失败，继续取消创建新的退款，取消提交时把失败记录标记为已处理，之前已处理的记录保持原来的处理时间；
- 取消提交前失败时，店主通知叫店主继续取消、不要用其他方式退款，失败记录不能手动标记为已处理；
- 取消事务重读时发现新的失败记录，返回 `processing`；
- 取消提交后失败，订单保持 `cancelled`，库存不变；
- 店主通知发送失败时返回 503，重投后补发；
- 标记为已处理，以及版本过期时拒绝。

把以下故障分开验证：

- **退款已生效但调用超时或返回 500。** 测试 Payments adapter 先返回 `processing`，再返回 `fully_refunded`，验证继续取消只提交一次取消与退库。
- **Payments 明确成功但本地事务失败。** 通过已有的 `AppDeps.startUnitOfWork` 注入故障：[useTestApi](../../packages/api/test/support/test-api.ts) 提供 `failNextCommits`，让测试控制接下来的 `commit()`（提交前失败、提交后回答丢失，或在提交前投递一个付款事件）。[addWrite](../../packages/api/src/platform/dynamodb-unit-of-work.ts#L40) 检查 `unit instanceof DynamoDbUnitOfWork`，不能用新对象包装事务，所以只在真实的实例上替换 `commit()`。分别覆盖提交前失败和提交结果未知，检查订单版本、库存和重复的继续取消。[AppDeps](../../packages/api/src/app.ts#L80)

前端测试检查取消前确认、Stripe 拒绝退款和处理中的反馈、刷新后的继续操作、已退款金额、未退回库存的行、通知重发、退款失败记录的显示与标记为已处理、订单列表的“退款失败”标记。Stripe adapter 另有测试，用 `Stripe.createFetchHttpClient` 换掉 HTTP 层：`refund.failed` 找订单的逻辑，以及 `refundInFull` 的判断（创建前后之间有别的退款、创建后合计仍不足、Stripe 拒绝、读取失败）。不带金额的退款、`pending` 的约定和退款失败的事件这些 Stripe 自身的行为，另用测试模式验证（ADR 0012 的检查项）。
