# 退款事件记录 Charge 的累计退款金额，只增不减

店主在 Stripe 后台做的退款（例如退货时的部分退款）要记录到订单上，不改变订单状态和库存，处理是幂等的（#15）。Stripe 每次退款（部分或全额）都发送 `charge.refunded`，同一个事件可能投递多次，也可能乱序。

## 记录 `amount_refunded`，取较大的值

`charge.refunded` 的对象是 Charge，它的 `amount_refunded` 是这笔付款到目前为止退款的总额（日元没有辅助单位，就是日元）。订单记录这个总额（`refunded`，DynamoDB 里是 `refundedYen`），而不是把每个事件的金额加起来。总额只会增加，所以事件报来的总额不大于订单上的值时什么都不改：重复投递的事件报的是同一个总额，迟到的旧事件报的是更小的总额，都不会改动订单，订单的版本号也不变。比订单上的值大时，以订单版本号为条件写入，冲突时重读再判断（ADR 0008）。

ADR 0009 原来打算按退款 id 去重、累加金额。现在不这样做，原因是：
- Charge 的退款列表（`refunds`）默认不包含在事件里，要按 id 去重得另外调用 API；
- 总额本身已经是 Stripe 算好的结果，取较大的值就同时解决了重复投递和乱序。

## 订单号来自 Charge 的 metadata

结账时 Checkout Session 的 `payment_intent_data.metadata` 带着订单号（#12 起就是这样）。PaymentIntent 创建 Charge 时，Stripe 把 metadata 复制到 Charge 上，所以 `charge.metadata.orderId` 就是订单号，不需要查询 API，也不需要按 PaymentIntent 建索引。没有订单号的 Charge（例如在 Stripe 后台直接收的款）按"其他事件"处理；订单号不存在时记录日志后忽略，都返回 200。

## 退款不改变状态和库存

在 Stripe 后台做的退款可能只是部分退款，也可能是退货后退款（商品已经发出）。退款本身不能说明订单该不该取消、库存该不该退回，所以 webhook 只记录金额。取消订单和退回库存是店主在后台的操作，由取消订单的流程处理（#15 的其他部分）。

## 后果

- 后台的订单（`GET /api/admin/orders/:orderNumber`）返回 `refundedYen`，没有退款时是 0；后台订单页有退款时显示「返金額」。
- **退款后来失败时（ADR 0012）：** 订阅了 `refund.failed`。订单记录失败后，金额按 Stripe 当前的退款列表改写，可能减少；这样的订单收到 `charge.refunded` 也改为读取退款列表，不再取较大的值。没有失败记录的订单仍按本 ADR 处理。
- 取消订单的流程确认全额退款后，在取消的事务里把已退款金额记为订单合计，同样取较大的值，所以和 webhook 不会重复计算（ADR 0012）。
- Stripe 的 webhook 端点要加上 `charge.refunded` 事件（staging 和 production 都要加；见 README 的部署说明），否则退款不会通知到网站。退款失败的 `refund.failed` 也要加（ADR 0012）。
