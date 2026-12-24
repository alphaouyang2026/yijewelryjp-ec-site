# Issue #16：店铺设置与法律页面设计

[Issue #16](https://github.com/alphaouyang2026/yijewelryjp-ec-site/issues/16) · 父 issue [#1](https://github.com/alphaouyang2026/yijewelryjp-ec-site/issues/1)

店主在后台编辑店铺设置和三个政策页面，顾客在前台看到的运费、联系邮箱、特商法表记和政策页面都来自这里。现在的 `StoreSettings` 接口只返回配置的默认值（运费 ¥800，满 ¥20,000 免运费），购物车和结账已经通过店铺上下文的查询读取它，所以这张工单主要做三件事：
- 把店铺设置存进表里；
- 加上后台的编辑页；
- 加上前台读取设置的页面和区块。

购物车和结账的计算规则不用改。

## 实现与设计的差异

以代码和 [ADR 0013](../adr/0013-store-settings-and-policy-pages.md) 为准，下面几处和正文不同：
- 默认值不在仓储里，由应用层在读不到 item 时补上；部署配置合成一个 `StoreConfig`（默认运费、店主通知的收件地址）。
- 政策页面的种类直接用 URL 里的名字，即 `shipping-returns`，不是 `shipping_returns`。
- 运费设为 0 时，对外的门槛也按 0 处理，避免页面提示“再买多少免运费”。
- 特商法接口每项返回 `{ item, heading, text }`，标题也由 API 给出。
- Markdown 的 `#`、`##`、`###` 各降一级，最低到 `h4`（`####` 及以下都是 `h4`）；保留店主输入的换行。
- 白名单多了删除线 `s`、有序列表的 `start`、表格列的对齐和 `tel:` 链接，否则划掉的文字会像仍然有效，中断后继续的条款会重新从 1 编号，电话链接点了没反应。
- 加了 `markdown-it-cjk-friendly`：Markdown 的标准规则下，`**送料（税込）**は` 这样标点后面紧跟文字的强调不生效，会显示出星号。
- 没有联系邮箱时，首页不显示咨询一栏。
- 金额和邮箱各有自己的字段错误码：`amount_too_high`、`invalid_email`。

## 存储

店铺上下文在单表里用一个新分区 `STORE`，共四条 item：

| `sk` | 内容 |
| --- | --- |
| `SETTINGS` | 运费、免运费门槛、联系邮箱、店主通知语言、特商法表记的公司信息 |
| `POLICY#privacy` | 隐私政策的 Markdown（每种语言一份） |
| `POLICY#terms` | 利用规约 |
| `POLICY#shipping-returns` | 配送与退货政策 |

- 每条 item 带 `version` 和 `updatedAt`。每次写入版本号加一；新建时以 `attribute_not_exists(pk)` 为条件，修改时以读到的版本号为条件，冲突时返回 `stale`，和类别的写法一样。
- 政策页面各占一条 item，有两个原因：
  - 三个页面可以分别编辑，互不冲突；
  - DynamoDB 一条 item 最多 400 KB。每种语言的 Markdown 上限定为 20,000 字，一个页面三种语言最多约 180 KB（中日文每字 3 字节）。
- 还没保存过时没有 item，读取时用默认值：
  - 运费和门槛：沿用现在的配置值（`SHIPPING_FEE_YEN`、`FREE_SHIPPING_THRESHOLD_YEN`，未设置时为 ¥800 和 ¥20,000）；
  - 联系邮箱：未设置；
  - 店主通知语言：日语；
  - 特商法各项：空；
  - 政策页面：未编写。

  所以上线不需要迁移数据，店主第一次保存后，表里的值生效。

## 领域模型

```ts
type StoreSettings = {
  shippingRates: ShippingRates;           // 已有：fee、freeShippingThreshold
  contactEmail?: string;                  // 顾客看到的联系邮箱
  ownerNoticeLocale: Locale;              // 店主通知语言，默认 'ja'
  tokushoho: TokushohoInfo;               // 只有日语
  version: number;                        // 0：还没保存过
};

type TokushohoInfo = {
  sellerName: string;       // 販売業者
  representative: string;   // 運営統括責任者
  address: string;          // 所在地（可多行）
  phone: string;            // 電話番号
  paymentMethods: string;   // 支払方法
  paymentTiming: string;    // 支払時期
  deliveryTiming: string;   // 引渡時期
  returns: string;          // 返品・交換・キャンセル
  extraCharges: string;     // 商品代金以外の必要料金（送料以外，例如“なし”）
};

type PolicyKind = 'privacy' | 'terms' | 'shipping_returns';
type PolicyPage = { kind: PolicyKind; body: LocalizedText; updatedAt?: Date; version: number };
```

- 特商法表记里有三项不让店主手填，由网站生成，避免和实际不一致：
  - 販売価格：固定为“各商品ページに税込価格で表示”；
  - 送料：按运费和门槛生成，和购物车的计算永远一致；
  - メールアドレス：就是联系邮箱。
- 特商法各项保存时可以留空，这样店主可以先改运费，再慢慢补齐公司信息。后台设置页会列出还没填的项；前台页面不显示空着的行。是否填齐由 #19 的上线检查确认。
- 政策页面的正文是 `LocalizedText`：日语必填，其他语言可选，没填时显示日语（`textIn`）。
- 现在的 `StoreSettings` 接口（`shippingRates()`、`ownerNotifications()`）改为由仓储和默认值实现：
  - 店铺上下文的两个查询 `getShippingRates`、`getOwnerNotifications` 改读表，其他上下文的调用方不变；
  - `getOwnerNotifications` 多返回一个 `locale`；
  - `configuredStoreSettings` 改成只提供默认值，由入口传入。

### 邮箱的分工

| 邮箱 | 来源 | 用途 |
| --- | --- | --- |
| 联系邮箱 | 店铺设置（店主在后台填） | 页脚、首页的咨询说明、特商法表记 |
| 店主通知的收件地址 | 环境变量 `OWNER_NOTIFICATION_EMAIL`（不变） | 新订单通知、退款失败通知；也是发给顾客的邮件的 Reply-To |

收件地址仍放在部署配置里：它和 SES 的发件设置一起由店主在部署时决定，放进后台反而要处理“改错地址后收不到通知”的情况。两者通常是同一个邮箱，但不强制。

## Markdown 渲染

政策页面在读取时渲染，表里只存 Markdown：
- 一份数据，改过滤规则不用迁移；
- 页面很小，公开 API 由 CloudFront 缓存约 60 秒，不会每次都渲染。

渲染分两层：
1. **markdown-it**，`html: false`：Markdown 里写的原始 HTML（`<script>`、`<img onerror>` 等）原样转义成文字，不会变成标签；默认的 `validateLink` 拒绝 `javascript:`、`vbscript:`、`file:` 和非图片的 `data:` 链接。
2. **sanitize-html** 白名单再过滤一遍，兜底 markdown-it 的配置或升级出错：
   - 允许的标签：`h2`–`h4`、`p`、`ul`、`ol`、`li`、`strong`、`em`、`a`、`blockquote`、`hr`、`br`、`table` 相关、`code`、`pre`；
   - `a` 只允许 `href`，协议只允许 `http`、`https`、`mailto`；外部链接加 `rel="noopener noreferrer"`；
   - Markdown 的 `#` 降为 `h2`，因为页面标题已经是 `h1`。

前端用 `dangerouslySetInnerHTML` 显示 API 返回的 HTML，只用在政策页面的正文这一处。

## API

公开路由，缓存规则同商品目录（`PUBLIC_CACHE`）：

| 路由 | 返回 |
| --- | --- |
| `GET /api/store` | `{ shippingFeeYen, freeShippingThresholdYen, contactEmail \| null }`，给公告栏、页脚和首页 |
| `GET /api/tokushoho` | 特商法表记的各项（日语原文，空的项不返回），含生成的販売価格、送料和联系邮箱 |
| `GET /api/policies/:policy?locale=…` | `{ html \| null, contentLocale, translated, updatedAt }`。`contentLocale` 是正文实际的语言：没有译文时是 `ja`。`translated` 为真时页面注明以日语版为准。还没编写时 `html` 为 null，页面显示“准备中”。`:policy` 是 `privacy`、`terms`、`shipping-returns`，其他值返回 404。 |

后台路由，挂在现有的店主路由组里（店主会话 + CSRF）：

| 路由 | 行为 |
| --- | --- |
| `GET /api/admin/settings` | 店铺设置的当前值和 `version`，以及特商法里还没填的项 |
| `PUT /api/admin/settings` | 提交整个设置和 `version`。字段错误返回 400 `invalid_input`（沿用 `jsonBody` 的字段错误码），版本过期返回 409 `stale_version` |
| `GET /api/admin/policies/:policy` | 三种语言的 Markdown 和 `version` |
| `PUT /api/admin/policies/:policy` | 提交 `{ body: { ja, zh?, en? }, version }`，规则同上；日语为空返回 `required` |

校验规则：
- 运费和门槛：0 到 ¥99,999,999 的整数，门槛为 0 表示一律免运费；
- 联系邮箱：可以为空，填了必须是邮箱格式；
- 特商法各项：最多 1,000 字；
- 政策正文：每种语言最多 20,000 字。

## 店主通知语言

- 设置页提供 `ja`、`zh`、`en` 三个选项，默认日语。
- 发给店主的两封邮件都按这个语言发送：
  - 新订单通知：标题、正文、顾客语言的名称、订单行（商品名按这个语言，没有译文时显示日语）；
  - 退款失败通知：标题、正文和七种失败原因。
- 规格只提到新订单通知。设置名叫“店主通知语言”，只管一封会让人意外，所以退款失败通知也跟着设置（店主已确认）。代价是为退款失败通知和失败原因补中、英文文案。`CONTEXT.md` 里“退款失败通知（日语）”相应改为按店主通知语言。

## 前台

- **整站共用的数据：**
  - 店铺框架的 loader（`storeFrameLoader`）在读取购物车的同时读取 `GET /api/store`，通过框架的 context 交给页面，页面再传给 `StoreLayout`；
  - 公告栏的门槛、页脚的联系邮箱（`mailto:` 链接）、首页的配送与咨询说明都改用这些值，去掉翻译资源里 `[金額]`、`[送料]`、`[メールアドレス]` 这些占位符；
  - 读取失败时不显示金额和邮箱：公告栏隐藏，页脚不显示联系栏，首页说明改用不带金额的文字。
- **特商法表记页（`/tokushoho`）：** 标题和页面框架用当前语言，表格内容用日语原文，表格加 `lang="ja"`。
- **政策页面（`/privacy`、`/terms`、`/shipping-returns`）：**
  - 标题用当前语言，正文是 API 渲染好的 HTML；
  - 显示译文时，正文前注明以日语版为准，并链接到日语页面；
  - 还没编写时显示“准备中”；
  - 四个页面在三种语言下都有路由，页脚的链接已经指向这些路径（`paths.ts`）。
- 这些页面的 title、meta 和 sitemap 由 #17 处理，这里只保证路由和 API 存在。

## 后台

- **`/admin/settings`**（替换现在的占位页），分四组，一个表单一起保存：
  - 运费：国内运费、免运费门槛；
  - 联系方式：联系邮箱；
  - 店主通知语言；
  - 特商法表记：各项是多行文本框。

  页面顶部提示特商法还有哪些项没填。
- **`/admin/settings/policies/:policy`：**
  - 三个政策页面各有一个编辑页，每种语言一个 Markdown 文本框（`LocalizedTextField` 的多行模式）；
  - 页面上有“在前台查看”的链接；
  - 不做实时预览：预览要在前端再渲染一次 Markdown，和 API 的过滤规则可能不一致。保存后打开前台页面查看即可。
- 保存的成功、字段错误、版本过期提示沿用 `useAdminChanges`。

## 代码与测试

| 范围 | 改动 |
| --- | --- |
| 店铺上下文 | `store/domain`：`StoreSettings`、`TokushohoInfo`、`PolicyPage` 和两个仓储接口。`store/application`：公开查询（店铺信息、特商法、政策页面）、后台用例（读取和修改设置、读取和修改政策页面），以及 Markdown 渲染。`store/infrastructure`：DynamoDB 仓储，读不到 item 时用默认值。`store/interface`：公开路由和后台路由。 |
| 订单上下文 | 新订单通知和退款失败通知按 `ownerNotifications().locale` 生成，`order-emails.ts` 增加这两封邮件和失败原因的中、英文文案。 |
| 入口与测试工具 | `lambda.ts`、`local.ts` 改为传入默认值；`useTestApi` 用 DynamoDB 仓储（不再固定运费），测试通过后台 API 修改设置。 |
| 前端 | 店铺框架读取店铺信息；`StoreLayout`、`AnnouncementBar`、`SiteFooter`、`ServiceInfo` 接收设置值；新增特商法页、政策页、后台设置页和政策编辑页；三种语言的文案。 |
| 依赖 | API 增加 `markdown-it`、`sanitize-html` 及其类型定义。 |
| 文档 | 新增 ADR 0013（店铺设置的存储与政策页面的渲染）；`CONTEXT.md` 补充“店主通知语言”和“联系邮箱”；更新 `data-model-uml.md`。 |

API 测试：
- 修改运费和门槛后，购物车的运费、结账创建的订单的运费按新值计算，包括门槛边界；
- 没保存过设置时用默认值；
- 特商法数据来自设置，在 `zh`、`en` 下也返回日语原文；空的项不返回；
- Markdown 里的 `<script>`、`<img onerror>`、`javascript:` 链接、`data:` 链接都不会出现在返回的 HTML 里；`#` 降为 `h2`；
- 政策页面按请求的语言返回，没有译文时返回日语，`translated` 与 `contentLocale` 正确；还没编写时 `html` 为 null；
- 新订单通知和退款失败通知按店主通知语言发送；
- 字段错误、版本过期；
- 后台路由要求店主会话和 CSRF（现有的路由遍历测试自动覆盖新路由）。

前端测试：
- 政策页面：显示正文、译文提示、准备中；
- 特商法页面：在英语页面下显示日语内容；
- 页脚的联系邮箱链接和公告栏的门槛；
- 后台设置页：保存、字段错误；
- 政策编辑页：保存三种语言。
