# yijewelryjp-ec-site

Y&I Jewelry 的线上销售网站。规格见 issue #1，统一语言见 [`CONTEXT.md`](CONTEXT.md)，架构决策见 [`docs/adr/`](docs/adr/)。

## 仓库结构

npm workspaces 的 monorepo：

| 包 | 目录 | 内容 |
| --- | --- | --- |
| `@yi/api` | `packages/api` | Hono JSON API。本地用 Node.js 运行，部署时作为 Lambda 处理 API Gateway HTTP API 的请求（`src/lambda.ts`）。 |
| `@yi/web` | `packages/web` | React 单页应用（Vite、React Router）。通过 Hono RPC 客户端调用 API，只从 `@yi/api` 导入类型。 |
| `@yi/infra` | `packages/infra` | AWS CDK（TypeScript）：DynamoDB、S3、Lambda、API Gateway HTTP API、CloudFront、店主登录用的 Cognito 用户池和 Secrets Manager，以及部署用的 GitHub OIDC 角色。见下面的"部署（AWS）"。 |
| `@yi/e2e` | `packages/e2e` | 端到端测试（Playwright），见"端到端测试"。 |

### API：DDD 分层（[ADR 0002](docs/adr/0002-backend-ddd-layers.md)）

```
packages/api/src/
├── shared-kernel/    共享内核：金额（Money）、语言（Locale）、多语言文本（LocalizedText）、时钟（Clock）、日志（Logger）
├── interface/        各上下文接口层共用的部件：locale 查询参数和 JSON 请求体的 Zod 校验（字段错误的格式）、后台表单共用的字段规则、缓存规则
├── catalog/          商品目录 ┐
├── ordering/         订单     │ 限界上下文，各有四层：
├── store/            店铺     │   domain/ application/ infrastructure/ interface/
├── identity/         店主身份 ┘
├── operations/       健康检查（不是上下文，按同样的方式分层）
├── pages/            各页面的 HTML（title、链接预览、结构化数据）、sitemap.xml、robots.txt（不是上下文，同样分层）
├── platform/         基础设施层用的技术部件：DynamoDB 单表、读取 Secrets Manager、写日志；dynamodb-local.ts 只供本地开发和测试使用
├── app.ts            createApp：把注入的适配器交给各用例，挂上各模块的路由
├── site.ts           createSite：createApp 加上各页面的 HTML，即 Lambda 提供的整个网站
├── dynamodb-adapters.ts  DynamoDB 上的仓储和表探测
├── local.ts          本地入口（Node.js + DynamoDB Local，店主登录用开发用身份，见"后台登录"）
├── lambda.ts         Lambda 入口（启动时从 Secrets Manager 读取机密，店主登录用 Cognito）
└── index.ts          前端唯一能导入的模块，只导出类型
```

分层规则（`npm run lint` 检查）：

- 依赖方向：接口层 → 应用层 → 领域层；基础设施层实现领域层定义的接口。
- 领域层和应用层不使用 Hono、Zod、AWS SDK 和 `platform`；Hono 路由和 Zod 校验只在接口层（包括共用的 `interface`），AWS SDK 调用和 `platform` 只在基础设施层。
- 上下文之间只通过对方的应用层交互；共享内核、`interface` 和 `platform` 不引用任何上下文。
- 入口负责组装：选择适配器（DynamoDB 仓储、时钟、日志、AdminIdentity），通过 `createApp` 注入应用层。测试用同样的方式注入。
- 记日志只用注入的 `Logger`，不直接用 `console`；不写入顾客资料（见"告警与日志"）。
- 开发用的模块（`platform/dynamodb-local.ts`、`identity/infrastructure/dev-admin-identity.ts`、把邮件打印在终端里的 `ordering/infrastructure/console-mailer.ts`、代替照片存储桶的 `local-photo-bucket.ts`、示例照片 `local-sample-photos.ts`）只有 `local.ts` 能导入（测试也可以用 DynamoDB Local），生产代码不会加载。
- 所有后台 API 都挂在 `app.ts` 里的同一个路由组下，由店主会话守卫（`identity/interface/owner-only.ts`）统一检查，见"后台登录"。

### 前端：Atomic Design（[ADR 0003](docs/adr/0003-frontend-atomic-design.md)）

```
packages/web/src/
├── components/
│   ├── atoms/        Logo、Icon、Label、LocalizedLink、Button
│   ├── molecules/    NavLinkList、SectionHeading、LocaleSwitcher
│   ├── organisms/    AnnouncementBar、SiteHeader、SiteFooter、AdminHeader、AdminNav
│   ├── templates/    StoreLayout、AdminLayout
│   └── pages/        路由对应的页面，及其 loader 和测试
├── app/              路由表（每种语言一棵）和每种语言的根路由
├── i18n/             语言、语言前缀的路径、三种语言的翻译资源、按语言加载的字体
├── api.ts            Hono RPC 客户端和由 API 推出的响应类型
├── adminForms.ts     后台表单的值与 API 请求体之间的转换、API 返回的字段错误
├── adminChanges.ts   后台页面发送修改、显示结果（完成、输入错误、版本冲突）并在保存后重新加载数据的 hook
├── paths.ts          页面路径（`PagePath` 类型，不带语言前缀）
├── brand.ts          logo 和品牌名
├── browser.ts        离开 React 应用、转到它不处理的页面（如 API 的登录入口）
├── styles/           tokens.css（设计 token）和 global.css
└── test/             测试工具和 MSW handler
```

分层规则（`npm run lint` 检查）：

- 依赖只能向下：atoms ← molecules ← organisms ← templates ← pages。
- 只有 pages 调用 API，而且通过 `api.ts` 建立的客户端；其他代码只通过 props 拿数据（可以使用 API 的类型），不导入 `hono/client`，也不手写 `/api` 的 URL。
- 原子不包含固定文字，也不用 `useMessages()`，文字从 props 传入；分子和有机体用 `useMessages()` 取界面文字。
- 站内链接一律用 `LocalizedLink`，不直接用 React Router 的 `Link`。
- 非界面代码（路径、API 客户端、品牌常量、多语言）放在 `components` 之外。

设计 token（颜色、字体、间距）集中在 `packages/web/src/styles/tokens.css`，组件样式用 CSS Modules，只使用 token。

### 多语言（[ADR 0004](docs/adr/0004-locale-in-url-path.md)）

- `/` 是日语（默认），`/zh/` 是简体中文，`/en/` 是英语，其他页面同样加前缀。语言只由 URL 决定。
- 界面文字在 `packages/web/src/i18n/messages/{ja,zh,en}.ts`。中文和英语资源的类型来自日语资源，键缺少或多出时类型检查失败。
- `<html lang>` 跟着语言变（`ja`、`zh-Hans`、`en`），字体按它切换；中文字体只在中文页面加载。
- API 返回多语言内容的接口要求 `locale` 查询参数（如 `/api/home?locale=zh`），缺少或不支持时返回 400。

## 准备

- Node.js 24（见 `.nvmrc`）和 npm 11
- Docker（用来运行 DynamoDB Local）

```sh
npm install
```

## 本地启动

```sh
npm run dev
```

这一条命令会同时启动：

- DynamoDB Local（Docker，`localhost:8100`，数据只在内存里，停止后清空）
- API（`http://127.0.0.1:8787`，修改代码后自动重启，启动时自动建表）
- 前端 Vite 开发服务器（`http://localhost:5173`），把 `/api` 的请求代理给 API

浏览器打开 http://localhost:5173/ （日语）、http://localhost:5173/zh/ 或 http://localhost:5173/en/ 。后台在 http://localhost:5173/admin （本地登录见"后台登录"）。按 Ctrl+C 停止全部进程（包括 DynamoDB Local 容器）。

后台上传的商品照片在本地不进 S3：API 的本地服务器代替照片存储桶（`src/local-photo-bucket.ts`），像 S3 一样检查预签名 POST 的签名、有效期和各项条件，照片保存在内存里，在 `/images/*` 下提供；Vite 把 `/local-s3` 和 `/images` 也转给 API。和 DynamoDB Local 一样，API 重启后照片就没有了；示例商品的照片（`packages/api/scripts/sample-photos`）是文件，重启后还在。

需要示例商品时，在 `npm run dev` 运行期间另开一个终端执行 `npm run db:seed`：写入 4 个类别、8 件示例商品（含照片、主推、多尺寸不同价格、库存紧张、售罄、草稿、归档）和 3 个示例订单（已付款、已发货、已取消），内容和[前台页面设计](docs/designs/storefront-redesign/index.html)的画面一致，并打印订单页的地址。同名的类别和商品会被覆盖。DynamoDB Local 的数据只保存在内存里，容器停止后要重新执行。

## 运行测试

API 测试需要 DynamoDB Local 在运行（每个测试文件自动新建一张表，结束后删除）：

```sh
npm run db:start   # 在后台启动 DynamoDB Local
npm test           # API 测试 + 前端测试
npm run db:stop    # 停止并删除容器
```

也可以分开运行：`npm run test:api`、`npm run test:web`。前端测试不需要 DynamoDB Local。端到端测试不在 `npm test` 里，另外运行，见"端到端测试"。

### 三层测试

- **API（`packages/api/test`）：** 像入口一样组装 API，只是换成测试适配器，在进程内通过 Hono 的 request 接口发请求。`useTestApi()` 提供会保存 cookie 的客户端（`api.client()`，类型来自 API 路由）、可以控制的时钟（`api.clock`）、内存版的身份提供方（`api.identity`）和让客户端以店主身份登录的 `api.signIn(client)`、返回已登录店主的客户端和带 CSRF 令牌的请求头的 `api.owner()`、列出全部路由的 `api.routes`（逐一检查后台路由的测试用它），以及直接写入后台做不出来的数据（结账锁定的库存、过去的上架时间等）的 `api.seed`（结果仍然只通过 API 检查）。
- **前端（`packages/web/src/**/*.test.tsx`）：** 用 React Testing Library 渲染真实的路由表（`renderRoute('/zh/')`），用 user-event 像用户那样操作，用 MSW 在网络层拦截 `/api`。模拟响应用 `test/api-mocks.ts` 里按 API 类型编写的 handler。前台每个页面的外框都会查询购物车（页头的件数）和店铺信息（公告栏和页脚），所以 `test/server.ts` 默认回答空购物车（`emptyCart`）和 `storeInfo`，重置 handler 后也保留；测试用 `server.use(mockApi.cart(...))` 换成别的购物车，修改购物车后要刷新的，传入返回当时购物车的函数。页面让浏览器离开 React 应用时（如去登录），测试监视 `browser.leaveFor` 看它去哪里（jsdom 不能真的跳转）。照片上传测试用 `mockApi.photoStorage` 模拟 S3；jsdom 的 `FormData`、`File` 不能由 Node 的 fetch 发送，`test/setup.ts` 在发送前把它们换成 Node 的。

- **端到端（`packages/e2e`）：** 用 Playwright 在真实的浏览器里走完整的流程，见下一节。

不给单个组件、领域对象或用例写单元测试：业务规则通过 API 的 HTTP 接口测试，界面行为通过页面测试，端到端测试只检查各部分接起来以后的主要流程。

### 端到端测试

第一次运行前安装浏览器：`npx playwright install --with-deps --only-shell chromium`。然后（DynamoDB Local 要在运行）：

```sh
npm run test:e2e                             # 先构建前端，再运行全部
npm run test:e2e -- stock                    # 只运行 tests/stock.spec.ts
npm run test:e2e -- --project=mobile         # 只用手机尺寸的浏览器
```

想看着浏览器操作（需要能显示窗口，WSL2 上是 WSLg），先安装完整版浏览器：`npx playwright install chromium`。然后：

```sh
SLOW_MO=500 npm run test:e2e -- purchase --headed --workers=1 --project=desktop  # 打开窗口，每步停 0.5 秒
npm run test:e2e -- --ui                     # 测试界面：选择测试运行，逐步回看每个操作
```

每个测试都打开一家自己的店（`support/shop.ts`）：新的 DynamoDB 表、空闲端口、前端的生产构建，以及和 Lambda 一样组装的 API。所以测试可以同时运行，互不影响。设计见 [ADR 0015](docs/adr/0015-end-to-end-tests.md)。

| 文件 | 检查什么 |
| --- | --- |
| `purchase.spec.ts` | 从首页买到收到邮件、打开订单页；中文购物全程保持中文；付款通知迟到；订单页要有令牌 |
| `stock.spec.ts` | 最后一件不会卖给两个人；离开付款页或付款页过期后，库存释放 |
| `storefront.spec.ts` | 类别、排序、草稿不可见、语言切换、购物车保留和改价提示、手机上不横向滚动 |
| `search-and-sharing.spec.ts` | 每个页面的 HTML 标题和 React 的一致；换页后标题更新、canonical 移除；草稿返回 404 |
| `admin-orders.spec.ts` | 发货、取消并全额退款、退款处理中、被拒绝和事后失败、邮件发送失败后补发 |
| `admin-shop.spec.ts` | 新增商品（含照片）并上架、下架、两人同时编辑、类别排序、类别删除、运费和特商法、政策页面、登出、锁定数 |

- `customer`、`otherCustomer`、`owner` 是各用一个浏览器的人；`shop.stripe` 扮演 Stripe，`shop.mail(收件人)` 是发出的邮件，`shop.seed` 直接写入商品和类别。
- 页面抛出错误、请求了外部网站，或 API 记了 error 日志时，测试也会失败。测试故意引起的错误用 `test.use({ expectedErrors: [事件名] })` 声明。
- 标了 `@mobile` 的测试还会用手机尺寸再跑一遍。
- 失败的测试在 `packages/e2e/test-results/` 里留下截图和 trace，用 `npx playwright show-trace <trace.zip>` 逐步查看；CI 上从失败的运行下载 `playwright-report`。

**测不到的：** 真正的 Stripe、SES、Cognito（MFA）、S3 和 CloudFront（包括约一分钟的缓存），以及 Safari。这些在 staging 上手动检查（#19）。

## 搜索引擎与链接预览

React 应用的 HTML 本身没有内容，所以页面的 HTML 由 API 返回（`packages/api/src/pages`）：在构建出的 `index.html` 里写入该页的信息，页面内容仍由 React 显示。设计见 [ADR 0016](docs/adr/0016-page-html-from-the-api.md)。

| 页面 | HTML 里写入什么 |
| --- | --- |
| 首页、商品列表、类别、商品、特商法表记、政策页面 | title、canonical、hreflang（`ja`、`zh-Hans`、`en`、`x-default`）、Open Graph；前四种另有 description |
| 商品 | 另有 schema.org 的 Product：每个规格的日元价格和库存状态。预览用第一张照片，description 以含税价格开头 |
| 购物车、结账、订单页、后台 | 默认 title 和 noindex |
| 不存在的页面、草稿、归档商品 | 返回 404 和 noindex，不缓存 |

- 没有照片的页面用 `packages/web/index.html` 里 `og:image` 的图片（黑金 logo）。
- `sitemap.xml` 列出首页、类别、已上架的商品和店主已写好的政策页面，每种语言一个 URL。`robots.txt` 排除后台、购物车、结账和订单页；不排除 `/api`，因为搜索引擎运行页面时要读它。
- 页面标题在 API（`page-texts.ts`）和前端的翻译资源里各有一份，要一起改；端到端测试检查两边一致。首页和列表页的 description 也在 `page-texts.ts`。
- staging 的页面都带 `X-Robots-Tag: noindex`，不会被收录，链接预览仍然可以检查。
- `npm run dev` 由 Vite 提供页面，不写入这些信息，也没有 sitemap 和 robots.txt；它们用 API 测试（`pages.test.ts`）和端到端测试检查。

## 购物车

购物车只保存在签名 cookie `__Host-yi_cart` 里（HTTP-only、Secure、SameSite=Lax，修改后 30 天有效），服务器不存储；设计见 [ADR 0007](docs/adr/0007-cart-in-a-signed-cookie.md)。接口都在 `/api/cart` 下，不缓存，都要求 `locale` 查询参数（商品名称、规格和替代文字按这个语言返回），成功时都返回修改后的整个购物车：

| 路由 | 作用 |
| --- | --- |
| `GET /api/cart?locale=…` | 查看购物车。不写 cookie |
| `POST /api/cart/lines?locale=…` | 加入 `{ productSlug, sku, quantity }`（加入的件数）。购物车里已有这个规格时并入原来的行 |
| `PUT /api/cart/lines/:lineId?locale=…` | 把一行的数量改为 `{ quantity }`（1 以上） |
| `DELETE /api/cart/lines/:lineId?locale=…` | 删除一行。不在购物车里也返回 200 |

- 返回的每一行带 `lineId`（不透明的 id，修改和删除时原样回传）、当前语言的名称和规格、主照片、当前单价、数量、数量的上限（`maxQuantity`，即现在的可售数）、行金额（`lineAmountYen`）、是否可售（`available`）和购物车提示（`notices`：`unlisted`、`sold_out`、`quantity_reduced`、`price_changed`）。购物车另带 `quantity`（各行数量之和，即页头显示的件数）、`subtotalYen`、`shippingYen`、`totalYen`、`freeShippingThresholdYen`、`freeShippingRemainingYen`。金额都是含税日元，由 API 计算，前端只显示。
- 拒绝时什么都不改，也不写 cookie：商品不存在、未上架或没有这个规格时 404 `not_found`；售罄时 409 `sold_out`；数量（加入时连同购物车里已有的）超过可售数时 409 `exceeds_available`（带 `availableStock`）；已有 20 行还要加新的一行时 409 `cart_full`（带 `maxLines`）；加入或修改数量后签名 cookie 会超过 4000 字节（浏览器约 4 KB 的上限，SKU 用日文时 20 行以内也可能超出）时 409 `cart_too_large`；修改不在购物车里的行时 404 `not_in_cart`；请求体不是 JSON 或不合格时 400 `invalid_input`。
- 被篡改或格式不对的 cookie 当作空购物车。购物车接口不要求 CSRF 令牌（理由见 ADR 0007）。
- 运费和免运费门槛来自店铺设置（见"店铺设置与政策页面"）；店主第一次保存之前用配置的默认值（见"环境变量"）。
- 前台：在商品详情页选规格和数量加入购物车；购物车页（`/cart`、`/zh/cart`、`/en/cart`，noindex）可以修改数量、删除行，只显示 API 返回的金额和提示；下架的行（包括规格已不存在的）只显示名称，不链接到商品页（那里已经买不到它）。商品详情页的数量不设上限（商品接口只给库存状态，不给可售数），超过可售数时由 API 拒绝（409 `exceeds_available`），页面显示还能买几件。页头的件数由包住所有前台页面的外框路由（`components/pages/store/`）读取 `GET /api/cart` 得到，读取失败时只是不显示件数；修改购物车成功后页面重新加载数据，件数随之更新。

## 结账

顾客在购物车页点「レジに進む」开始结账：API 按当前商品目录检查购物车，创建待付款订单（明细和价格快照、顾客的语言），在同一个 DynamoDB 事务里锁定每一行的库存，然后创建 Stripe Checkout 的付款页，前端跳转过去。设计见 [ADR 0008](docs/adr/0008-orders-and-checkout.md)。接口都在 `/api/checkout` 下，不缓存：

| 接口 | 作用 |
| --- | --- |
| `POST /api/checkout?locale=…` | 结账购物车 cookie 里的购物车，返回付款页 `{ url }`。购物车的行在付款完成前一直保留，cookie 只记下这个订单号 |
| `GET /api/checkout/orders/:orderId?token=…` | 感谢页的订单：`{ orderNumber, status }`。令牌不对时 404。订单已付款、且购物车 cookie 记着这个订单号时，各行减去这个订单买的数量（减到 0 的行去掉），只做一次：之后加入的商品、再打开感谢页都不受影响 |
| `POST /api/checkout/orders/:orderId/cancel` | 顾客从付款页返回、没有付款：请求体 `{ token }`（JSON）。先让 Stripe 结束付款页，再让订单过期、释放库存，返回 204；订单已不是待付款、或已经付款时什么都不改，也返回 204 |

- 订单号形如 `20261028153012-7KQ3`：下单时的日本时间（到秒）加 4 位随机字母数字（不含 I、L、O、U），按时间排序，同时是订单在表里的 key。
- 拒绝时什么都不锁定：购物车没有行时 409 `cart_empty`；任何一行的商品未上架、没有这个规格、或可售数少于数量时 409 `unavailable_lines`（带每一行的 `lineId`、当前语言的名称和规格、`availableStock`）；创建付款页失败时立即释放锁定，502 `payment_unavailable`；和其他结账反复冲突时 503 `checkout_busy`。前端在 409 时重新加载购物车（各行的购物车提示说明原因），并列出买不了的商品。
- 付款页（Stripe Checkout）：日元，明细用订单快照的内联价格数据（不用 Stripe Products），一个固定运费选项（达到免运费门槛时为 ¥0），收货地址只限日本，收集电话，31 分钟后过期（Stripe 要求至少 30 分钟，按它自己的时钟算，所以多留一分钟），元数据和 `client_reference_id` 带订单号，语言与订单一致（`ja`、`zh`、`en`）。
- 付款页返回的两个前台页面都带订单号和结账令牌（`?order=…&token=…`，令牌只有发起结账的顾客知道）：付款后回到感谢页 `/checkout/complete`（noindex），付款确认到达之前显示「確認中」和订单号；不付款返回时到 `/checkout/cancelled`，它取消结账后转到购物车页，商品都还在，库存也已释放。取消失败时照样转到购物车，库存在付款页过期、Stripe 发来过期通知后释放。
- 付款页只接受卡（Apple Pay、Google Pay 属于卡），都是当场付款；不接受便利店付款等之后才付的方式。
- 付款结果由 Stripe 的 webhook 通知，见"付款通知、邮件与订单页"。

### 本地结账

本地默认没有 Stripe：`npm run dev` 的 API 用开发用的付款替身（`ordering/infrastructure/dev-payments.ts`），结账后直接转到感谢页，像是立即付了款，但不会收到付款通知，订单一直是待付款、库存一直锁定（DynamoDB Local 停止后才清空；也可以打开感谢页地址里同一订单号和令牌的 `/checkout/cancelled?order=…&token=…` 释放）。

要在本地走一遍 Stripe 的测试模式（包括付款通知和邮件）：

1. 在 `packages/api/.env` 里设置 `STRIPE_SECRET_KEY` 为测试密钥（`sk_test_…`，见"环境变量"）。
2. 安装 [Stripe CLI](https://docs.stripe.com/stripe-cli)，登录后另开一个终端，把 Stripe 的事件转给本地 API：

   ```sh
   stripe listen --events checkout.session.completed,checkout.session.expired,charge.refunded,refund.failed \
     --forward-to http://localhost:8787/api/payment-events
   ```

   它显示的 `whsec_…` 是转发事件的签名密钥，填进 `.env` 的 `STRIPE_WEBHOOK_SECRET`。
3. 重新启动 `npm run dev`。付款页会转回 `http://localhost:5173`，测试卡号 `4242 4242 4242 4242`（有效期填任意未来的年月，CVC 任意 3 位）。

本地的邮件不发出去，内容打印在 API 的终端里。

## 付款通知、邮件与订单页

Stripe 用 webhook 通知付款结果，API 校验签名后处理；顾客付款后收到下单确认邮件，店主收到新订单通知，顾客用邮件里的链接查看订单页，不需要账号。设计见 [ADR 0009](docs/adr/0009-payment-events-and-order-emails.md)。

| 接口 | 作用 |
| --- | --- |
| `POST /api/payment-events` | Stripe 的 webhook。签名不对（或请求体被改过）时 400 `invalid_signature`；处理完（或不需要处理）时 200；有邮件发送失败时 503 `try_again_later`，Stripe 之后会再投递 |
| `GET /api/orders/:orderId?token=…&locale=…` | 订单页的订单：状态、下单时间、各行、小计、运费、合计、其中消费税、收货地址（付款前为 `null`）、发货信息（快递公司、运单号、发货时间，发货前为 `null`），文字用请求的语言。令牌不对时 404 |

- **付款完成**（`checkout.session.completed`）：订单从待付款变为已付款，保存顾客在付款页填写的邮箱、电话和收货地址；锁定的库存转为已售（在库数和锁定数都减去购买数量），两者在一个事务里。然后发送两封邮件。
- **付款页过期**（`checkout.session.expired`）：订单过期，释放锁定的库存。顾客从付款页返回时已经取消的订单，收到这个通知时什么都不改。
- **退款**（`charge.refunded`，部分退款和全额退款都会发送）：订单记录这笔付款到目前为止的已退款金额（Charge 的 `amount_refunded`），状态和库存不变。金额只增不减：重复投递或迟到的旧通知报的金额不比订单上的大，什么都不改（[ADR 0011](docs/adr/0011-refund-events.md)）。订单号来自 Charge 的 metadata；没有订单号的 Charge 和不存在的订单都忽略（返回 200）。订单上已有退款失败记录时，改为按下一条读取 Stripe 的退款列表。
- **退款失败**（`refund.failed`，卡的退款可能先成功、后来才失败）：订单号来自退款的 metadata（网站自己做的退款），没有时读取这笔退款的 Charge。订单按 Stripe 当前的退款列表记录：已退款金额改为失败和取消以外的退款合计（会减少），每笔失败的退款按退款 ID 记一次（金额、原因、记录时间）；状态和库存不变。然后按店主通知语言给店主发退款失败通知（地址同新订单通知），发送失败时 503，Stripe 重投时补发。读取 Stripe 失败时 500，Stripe 也会重投（[ADR 0012](docs/adr/0012-order-cancellation-and-refund-failures.md)）。
- **重复投递和不符合状态的通知：** Stripe 可能把同一个通知投递多次。订单和库存只按订单当前的状态变化一次：已付款的订单不会再次付款，也不会过期；已过期的订单不会再付款。店主已经发货的订单收到重投的付款通知时，状态和库存不变，照样补发没发出的下单确认和新订单通知。不符合订单状态的通知记录日志后忽略（返回 200）；其中付了款但订单不存在或已过期的，会发告警邮件（见"告警与日志"）。其他类型的事件直接返回 200。
- **邮件：** 下单确认发给顾客（用下单时的语言：日、中、英），新订单通知发给店主（用店铺设置的店主通知语言，默认日语；地址是部署设置的 `OWNER_NOTIFICATION_EMAIL`，不设置时不发）。都是 HTML 和纯文本两部分，内容有商品、规格、单价、数量、小计、运费、合计、其中消费税（floor(合计 × 10 / 110)）、收货地址；顾客的邮件附订单页链接，店主的通知附顾客的邮箱、电话和语言。订单上记录已经发出的邮件：某封发送失败时 API 返回 503，Stripe 再投递时只补发没发出的那封，已经发出的不会再发。
- **感谢页：** 付款确认到达之前显示「確認中」，每 3 秒重新查询一次，最多 1 分钟；确认后显示「お支払い済み」和订单页的链接。
- **订单页** `/orders/:orderNumber?token=…`（noindex）：邮件里的链接，令牌就是结账令牌。显示订单号、下单时间（日本时间）、状态（发货后还有快递公司和运单号）、各行和金额、其中消费税、收货地址。语言由 URL 决定，和下单时的语言无关。

## 后台登录

店主在后台（`/admin`、`/zh/admin`、`/en/admin`）用 Cognito 托管登录页登录：邮箱、密码，加上验证器应用（Google Authenticator、1Password 等）里的 TOTP 一次性验证码。

### 流程

1. 进入后台页面时，前端向 `GET /api/admin/session` 查询会话。未登录（401）时，浏览器转到 API 的 `GET /api/admin/auth/sign-in?locale=…&returnTo=…`。
2. API 生成随机的 `state`，和要返回的后台页面（只能是 `/admin`、`/zh/admin`、`/en/admin` 及其下的页面，其他的一律换成当前语言的后台首页）一起存进一个签名 cookie（10 分钟有效），再把浏览器转到 Cognito 托管登录页（授权码流程，页面语言跟后台一致）。
3. 登录后 Cognito 把浏览器带回 `GET /api/admin/auth/callback?code=…&state=…`。API 核对 `state`，用授权码和应用客户端密钥向 Cognito 换取令牌，按用户池的 JWKS 验证 ID 令牌，然后发放会话 cookie 并跳回原来的后台页面。令牌只在 API 里用这一次，不保存，也不交给浏览器。登录没有完成时（`state` 不符或超过 10 分钟、授权码无效或已用过、Cognito 报告错误，比如店主在登录页取消），API 把浏览器转到登录时语言的 `/admin/sign-in-failed`（`/zh/admin/sign-in-failed`、`/en/admin/sign-in-failed`）：这个页面不需要会话，说明登录失败，并可以重新登录。
4. 会话 cookie（`__Host-yi_admin_session`）是 HTTP-only、Secure、SameSite=Lax 的签名 cookie。API 的签名 cookie 都由 `packages/api/src/interface/signed-cookies.ts` 读写：每个 cookie 用自己的密钥签名（由 Secrets Manager 里的签名密钥和 cookie 名派生），所以一个 cookie 的值不能冒充另一个 cookie；读取时还用 Zod 检查内容，不符合的当作没有 cookie。每次后台请求都把闲置时间重新算起，闲置 2 小时后过期；无论是否一直在用，登录 12 小时后也会过期，需要重新登录。API 只在登录时向 Cognito 确认店主身份，这个上限保证停用的店主不会一直保持登录。
5. 登出（`POST /api/admin/sign-out`）清除会话 cookie，再把浏览器转到 Cognito 的登出页，结束 Cognito 自己的登录状态（否则一小时内再登录不用输密码），最后回到当前语言的网站首页。

### 后台的商品与类别

后台 API 都在 `/api/admin` 下（所以都经过下面的权限检查）：

| 路由 | 作用 |
| --- | --- |
| `GET /api/admin/products?locale=…&status=…` | 全部商品（任何状态，或只看一种状态），按最近修改排序 |
| `POST /api/admin/products` | 创建商品（草稿） |
| `GET` / `PUT /api/admin/products/:slug` | 读取 / 修改商品的内容和规格 |
| `POST /api/admin/products/:slug/{list,unlist,archive,restore}` | 上架、下架、归档、恢复为草稿。没有删除 |
| `GET` / `POST /api/admin/categories` | 全部类别（按店主的顺序） / 创建类别（排在最后） |
| `PUT /api/admin/categories/:slug` | 类别改名 |
| `DELETE /api/admin/categories/:slug?version=…` | 删除没有商品的类别，返回 `{ slug }` |
| `PUT /api/admin/category-order?locale=…` | 按给出的顺序排列全部类别（一次最多 100 个，即一个 DynamoDB 事务的上限） |
| `POST /api/admin/photo-uploads` | 为一张照片签发 S3 预签名 POST（见下面的"商品照片"） |

- 输入由接口层的 Zod 校验：多语言文本日语必填（中文、英语留空即未填，显示时回退到日语）；价格和在库数是 0 以上的整数，价格最高 99,999,999 日元（Stripe 一次日元付款的上限）；slug 是用单个连字符连接的小写英文字母和数字，创建后不能修改；SKU 在整个目录内唯一；有锁定数的规格不能删除，在库数不能少于锁定数；每个商品至少一个规格。不合格时返回 400 `{ error: 'invalid_input', fields: [{ path: 'variants.0.priceYen', code: 'non_negative_integer' }, …] }`，前端按 `path` 把 `code` 对应的文字显示在字段旁边。
- 路径里的 `:slug` 不符合 slug 格式（或超过 80 个字符）时和不存在的商品、类别一样返回 404。排序中出现不存在的类别是 409 `stale_version`：它可能刚被删除。
- 每次修改都带上店主看到的 `version`。别人已经改过（或排序漏掉了别人新加的类别）时返回 409 `stale_version`，什么都不改，后台提示加载最新内容（见 [ADR 0005](docs/adr/0005-catalog-data-layout.md)）。任何状态都可以归档：归档已归档的商品返回 200，什么都不改（版本号不变）。当前状态不允许的上架、下架等返回 409 `invalid_status_transition`；后台只显示 API 给出的 `statusChanges`。
- 类别里还有商品时（草稿和归档也算），删除返回 409 `category_in_use`，什么都不改；先把这些商品改为其他类别或无类别。`version` 缺少或不是 0 以上的整数时返回 400。删除后因为缓存，前台可能要一两分钟才更新。

### 后台的订单、发货与取消

店主在后台查看订单、为已付款的订单填写快递公司和运单号并标记发货，顾客随即收到发货通知邮件；也可以取消已付款、未发货的订单，全额退款。设计见 [ADR 0010](docs/adr/0010-admin-orders-and-shipping.md) 和 [ADR 0012](docs/adr/0012-order-cancellation-and-refund-failures.md)。

| 路由 | 作用 |
| --- | --- |
| `GET /api/admin/orders?status=…` | 订单列表，新订单在前：不带 `status` 时是已付款、已发货、已取消的订单（待付款和已过期的不用店主处理，默认不显示），带上时只看这一种状态。有店主还没处理的退款失败时 `refundFailed: true` |
| `GET /api/admin/orders/:orderNumber?locale=…` | 一个订单：和订单页相同的内容，加上下单时的语言、顾客的邮箱和电话、发货通知是否已发出、取消是否进行中（`cancelling`）、取消通知是否已发出、没能退回在库数的行（`unreturnedLines`）、已退款金额（`refundedYen`，没有退款时为 0）、退款失败记录（`refundFailures`：金额、原因、记录和处理时间）、版本号。不存在时 404 |
| `POST /api/admin/orders/:orderNumber/shipment?locale=…` | 标记发货：`{ version, carrier, carrierName?, trackingNumber }`，快递公司是 `yamato`、`sagawa`、`japan_post` 或 `other`（`other` 时 `carrierName` 必填）。只有已付款的订单可以发货，其他状态 409 `invalid_status_transition`；版本不对 409 `stale_version`；输入不合格 400 `invalid_input`。返回发货后的订单，文字用请求的语言 |
| `POST /api/admin/orders/:orderNumber/shipping-notice?locale=…` | 重新发送没能发出的发货通知；已经发出的不会再发。返回订单（文字用请求的语言），这次也没发出时 `shippingNoticeSent` 仍是 `false`，后台提示发送失败。未发货的订单 409 `invalid_status_transition` |
| `POST /api/admin/orders/:orderNumber/cancellation?locale=…` | 取消订单并全额退款，或继续进行中的取消：`{ version }`。已取消时 200 和订单；退款还在处理中、结果不明或读不到 Stripe 时，以及提交前发现新的退款失败时，202 和订单（`cancelling: true`，之后用同一个接口继续）；Stripe 拒绝退款时 502 `refund_refused`（订单仍是已付款）。只有已付款的订单可以取消，其他状态 409 `invalid_status_transition`；版本不对 409 `stale_version` |
| `POST /api/admin/orders/:orderNumber/cancellation-notice?locale=…` | 重新发送没能发出的取消通知；已经发出的不会再发。未取消的订单 409 `invalid_status_transition` |
| `POST /api/admin/orders/:orderNumber/refund-failures/resolution?locale=…` | 店主用其他方式退款后，把退款失败标记为已处理：`{ version }`。版本不对 409 `stale_version`；取消中的订单 409 `invalid_status_transition`（继续取消，取消完成时自动标为已处理）；没有未处理的记录时什么都不改，返回 200 |

- **发货通知：** 标记发货后用顾客下单时的语言发送（日、中、英，HTML 和纯文本），内容有快递公司、运单号、各行和金额、收货地址、订单页链接，发出后记在订单的 `sentEmails` 里。邮件发送失败时订单照样是已发货，返回的订单 `shippingNoticeSent: false`，后台订单页提示并提供「発送通知メールを送信」按钮。
- **取消与退款：** 取消先在订单上写取消标记（之后不能发货），再向 Stripe 退款：每次先列出这笔付款的退款，已退清就不再退，有处理中的退款就等，否则不带金额退剩余的全部（已有部分退款时只补退差额）。确认全额退款后，在一个事务里把订单改为已取消、已退款金额记为合计、卖出的数量加回在库数（锁定数不变），然后用下单时的语言发送取消通知。规格已被删除的行不退库，记在 `unreturnedLines` 里，店主在商品编辑里补录。取消通知发送失败时后台提示并提供重新发送的按钮。
- **退款失败的处理：** 后台订单页列出每笔失败（金额、原因、记录时间）和该做的事：一般是用其他方式退款，处理后点「対応済みにする」；订单在取消中时是处理原因后点「キャンセルを続ける」，不要用其他方式退款（否则会退两次），取消完成时失败自动标为已处理。订单列表在状态后标「返金失敗」。
- **后台页面：** `/admin/orders` 列出订单（订单号、下单时间、收货人、件数、合计、状态），可以按状态筛选；`/admin/orders/:orderNumber` 显示一个订单的全部内容，已付款的订单下方是发货表单和「キャンセルと返金」（确认一次后取消），取消进行中时显示「キャンセルを続ける」。
- 后台商品页本来就显示每个规格的在库数和锁定数（#9）。

### 店铺设置与政策页面

店主在后台编辑运费、联系邮箱、店主通知语言、特商法表记的公司信息，和三个政策页面。设计见 [ADR 0013](docs/adr/0013-store-settings-and-policy-pages.md)。

| 路由 | 作用 |
| --- | --- |
| `GET /api/store` | 前台每个页面用的店铺信息：`shippingFeeYen`、`freeShippingThresholdYen`（0 表示一律免运费）、`contactEmail`（没填时为 `null`）。缓存约 60 秒，下面两个也是 |
| `GET /api/tokushoho` | 特商法表记的各项 `{ item, heading, text }`，只有日语，没填的项不返回 |
| `GET /api/policies/:policy?locale=…` | 政策页面（`privacy`、`terms`、`shipping-returns`，其他 404）：`{ html, contentLocale, translated, updatedAt }`。没有译文时返回日语；还没编写时 `html` 为 `null` |
| `GET` / `PUT /api/admin/settings` | 读取 / 保存全部店铺设置，带 `version`。读取时附上特商法表记还缺的项（`missingFromTokushoho`） |
| `GET` / `PUT /api/admin/policies/:policy` | 读取 / 保存一个政策页面的 Markdown `{ body: { ja, zh?, en? }, version }`，日语必填，每种语言最多 20,000 字 |

- 保存的规则同商品：字段不合格 400 `invalid_input`，版本过期 409 `stale_version`。
- 购物车和结账直接读表，保存后立即生效；公告栏、页脚、特商法表记和政策页面因为缓存，可能要一两分钟后才更新。
- Markdown 里不能写 HTML：原样显示为文字。正文的 `#` 显示为二级标题（页面标题是一级），换行保留。图片不显示。
- 后台页面：`/admin/settings`（店铺设置）和 `/admin/settings/policies/:policy`（政策页面）。前台页面：`/tokushoho`、`/privacy`、`/terms`、`/shipping-returns`。

### 商品照片

见 [ADR 0006](docs/adr/0006-product-photo-uploads.md)。

1. 店主在商品表单（新建和编辑都有）选择照片后，前端为每张照片发送 `POST /api/admin/photo-uploads`，带浏览器报告的 `{ contentType, size }`。不是 JPEG、PNG、WebP 时返回 400 `unsupported_photo_type`，超过 5 MB 时返回 400 `photo_too_large`，前端在照片区显示原因。
2. 否则 API 生成新的 key（`images/products/<随机 UUID>.<扩展名>`，从不重复使用），返回 `{ key, url, upload: { url, fields } }`。`upload` 是 S3 预签名 POST：策略限定这个 key、这个内容类型、1 字节到 5 MB，以及一年的 `Cache-Control: public, max-age=31536000, immutable`；有效 10 分钟。签名在 Lambda 里本地计算，不请求 S3。
3. 浏览器把文件直接 POST 到 S3（不经过 API）。S3 按策略再检查一次；失败时前端显示"上传失败"。
4. 上传成功后照片出现在表单里，店主填写替代文字（日语必填）、调整顺序或移除，然后和商品的其他内容一起保存（`photos: [{ key, alt }]`，最多 20 张）。key 必须是第 2 步那种格式，同一张照片不能出现两次，替代文字缺日语时返回 400（如 `photos.1.alt.ja: required`）。
5. 前台：商品详情的 `photos` 按店主的顺序列出每张照片的 `url`（`/images/products/…`，同一域名，CloudFront 从存储桶提供）和当前语言的 `alt`（没有译文时用日语）；列表、新作和主推的 `photo` 是第一张（没有照片时为 `null`，前端显示占位）。

从商品中移除的照片和从未保存的上传都留在存储桶里，不删除（key 不变，缓存或打开着的页面可能还在引用）。

### 权限检查

- 所有后台 API 都在同一个路由组里，由一个中间件（`packages/api/src/identity/interface/owner-only.ts`）检查：没有有效会话时返回 401。只有登录本身的 `/api/admin/auth/*` 在这个组外面。
- 修改数据的后台 API（GET、HEAD、OPTIONS 以外的方法）还要求 `X-CSRF-Token` 请求头等于会话的 CSRF 令牌，否则返回 403。前端从 `GET /api/admin/session` 拿到令牌。
- `packages/api/test/admin-routes.test.ts` 遍历路由表中的所有后台路由来验证这两条规则，以后新增的后台路由会被自动检查。

### 本地登录后台

本地开发不连接 Cognito：`npm run dev` 的 API（`src/local.ts`）使用开发用身份（`dev-admin-identity.ts`），打开 http://localhost:5173/admin 时会立即以 `owner@localhost`（可用 `DEV_OWNER_EMAIL` 修改）登录，不需要密码。除了"向 Cognito 换取身份"这一步，`state` 校验、会话 cookie、闲置过期、CSRF 都是生产代码。登出后回到首页。开发用身份只能由 `local.ts` 加载（ESLint 检查），Lambda 不会用到它。

会话 cookie 是 Secure 的；Chrome 和 Firefox 把 `http://localhost` 当作安全来源，会保存它。Safari 不会，所以本地请用 Chrome 或 Firefox 登录后台。

### 创建店主账号

用户池不开放自助注册，店主账号由有 AWS 管理员权限的人手动创建。每个阶段（staging、production）各有一个用户池，部署输出里的 `OwnerUserPoolId` 就是它的 ID：

```sh
aws cloudformation describe-stacks --stack-name YiJewelry-staging \
  --query "Stacks[0].Outputs[?OutputKey=='OwnerUserPoolId'].OutputValue" --output text
```

**AWS CLI：**

```sh
aws cognito-idp admin-create-user \
  --user-pool-id <OwnerUserPoolId> \
  --username owner@example.com \
  --user-attributes Name=email,Value=owner@example.com Name=email_verified,Value=true \
  --desired-delivery-mediums EMAIL
```

**控制台：** Amazon Cognito → 用户池（东京区域）→ 选择该用户池 → 用户 → 创建用户：选择"发送电子邮件邀请"，填写邮箱，勾选"将电子邮件地址标记为已验证"，让 Cognito 生成临时密码。

Cognito 会给这个邮箱发送临时密码（3 天内有效）。第一次登录时（部署输出的 `AdminUrl`）：输入邮箱和临时密码 → 设置新密码（至少 12 位，含大小写字母、数字和符号）→ 用验证器应用扫描二维码，输入一次性验证码完成 TOTP 设置。以后每次登录都需要密码和验证码。

- **停用或删除店主：** `aws cognito-idp admin-disable-user`（或 `admin-delete-user`）`--user-pool-id <OwnerUserPoolId> --username <邮箱>`。已经登录的会话不会立即失效：停用的店主最多 12 小时内（从登录算起）失去后台权限，闲置 2 小时则更早。
- **换了手机、无法提供验证码：** 删除该用户后重新创建，第一次登录时重新设置 TOTP。

## 其他命令

| 命令 | 作用 |
| --- | --- |
| `npm run typecheck` | 类型检查（`tsc --build`，前端使用 API 的类型声明） |
| `npm run lint` | ESLint，包括上面的分层规则 |
| `npm run build` | 构建前端，产物在 `packages/web/dist` |
| `npm run synth -w @yi/infra -- -c stage=staging` | 合成 CloudFormation 模板（需要先 `npm run build`；不需要 AWS 凭证） |

## 环境变量

本地开发时，API 的设置写在 `packages/api/.env`（不提交到仓库）：

```sh
cp packages/api/.env.example packages/api/.env
```

然后取消注释、填入需要的值。`npm run dev` 和 `npm run db:seed` 启动时读取这个文件；改了之后要重新启动 `npm run dev`。在命令行设置的同名变量优先于文件里的值。没有这个文件时全部用默认值。测试不读取它。

| 变量 | 用途 | 默认值 |
| --- | --- | --- |
| `DYNAMODB_ENDPOINT` | 本地开发和测试连接的 DynamoDB Local | `http://localhost:8100` |
| `TABLE_NAME` | DynamoDB 表名（Lambda 必须设置） | 本地开发为 `yijewelry-local` |
| `SESSION_SECRET` | 本地开发时签名后台会话 cookie 的密钥 | 固定的开发用值 |
| `DEV_OWNER_EMAIL` | 本地开发时以哪个邮箱登录后台 | `owner@localhost` |
| `SHIPPING_FEE_YEN` | 可选。运费（含税日元整数），本地和 Lambda 都读取；店主在后台第一次保存店铺设置之前用它。不是整数时 API 启动即报错 | `800` |
| `FREE_SHIPPING_THRESHOLD_YEN` | 可选。免运费门槛（含税日元整数），同上 | `20000` |
| `STRIPE_SECRET_KEY` | 可选。本地开发时用的 Stripe 测试密钥（见"本地结账"）；不设置时用开发用的付款替身 | 无 |
| `STRIPE_WEBHOOK_SECRET` | 可选。本地开发时 `stripe listen` 显示的签名密钥（`whsec_…`，见"本地结账"） | 无 |
| `OWNER_NOTIFICATION_EMAIL` | 新订单通知发到哪里。本地只打印在终端里；Lambda 由 CDK 按部署设置的同名变量设置，不设置时不发通知 | 本地为 `owner@localhost` |

Lambda 另外需要 `PHOTO_BUCKET`（照片所在的存储桶）、`SITE_URL`、`SITE_INDEXED`（production 为 `true`，其他为 `false`：不让搜索引擎收录）、`COGNITO_DOMAIN_URL`、`COGNITO_USER_POOL_ID`、`COGNITO_CLIENT_ID`、`COGNITO_CLIENT_SECRET_ARN`、`SESSION_SECRET_ARN`、`STRIPE_SECRET_KEY_ARN`、`STRIPE_WEBHOOK_SECRET_ARN`，有自定义域名时还有 `MAIL_FROM`（发件人；没有时不发邮件，日志里只记录没有发送），都由 CDK 设置（`packages/infra/lib/shop-stack.ts`）。

## CI

`.github/workflows/ci.yml`：每个 pull request 运行类型检查、lint、API 测试（DynamoDB Local 作为 service container）、前端测试、前端构建，以及 `cdk synth`（staging、production、带自定义域名、告警和预算的 production、部署权限栈）；另一个 job 同时运行端到端测试，失败时保存报告 7 天。

## 部署（AWS）

### 架构

每个阶段（`staging`、`production`）是一个 CloudFormation 栈 `YiJewelry-<stage>`，部署在东京（ap-northeast-1）：

```text
CloudFront（一个域名）
├── /api/*      → API Gateway HTTP API → Lambda（packages/api，Node.js 24，arm64）→ DynamoDB 单表（按需、PITR）
│                                                  ├→ Secrets Manager（Cognito 应用客户端密钥、会话 cookie 签名密钥、Stripe 密钥和 webhook 签名密钥，启动时读取）
│                                                  ├→ Cognito 用户池（店主登录：托管登录页、令牌端点）
│                                                  ├→ Stripe（付款页；付款通知从 Stripe 发到 /api/payment-events）
│                                                  └→ SES（下单确认、新订单通知）
├── /assets/*   → S3（Vite 带哈希的文件，缓存一年）
├── /images/*   → S3（商品照片，key 不变，缓存一年）
└── 其他路径     → 同一个 Lambda（各页面的 HTML、sitemap.xml、robots.txt，见"搜索引擎与链接预览"）
```

- **API 的缓存：** CloudFront 只按 API 返回的 `Cache-Control` 缓存（`packages/api/src/interface/cache-control.ts`）：公开的数据（商品目录、店铺信息、特商法表记、政策页面）和各页面的 HTML 约 60 秒，过期后先返回旧内容再刷新；其他所有响应都是 `no-store`。
- **前端上传：** 部署时先上传带哈希的文件，再更新 Lambda（`index.html` 在它的包里）。CloudFront 上缓存的旧 HTML 约一分钟后换成新的，在那之前仍能用，因为旧的哈希文件不会被删除，商品照片也不会。
- **照片上传：** 店主的浏览器用 API 签发的预签名 POST 把照片直接上传到存储桶的 `images/products/` 下。存储桶允许来自网站的跨域 POST（没有自定义域名时允许任何 `https://*.cloudfront.net`，因为存储桶无法引用依赖它的分配的域名；授权上传的是签名的策略，不是 CORS）。Lambda 只能写 `images/products/*`。
- **两个阶段的区别：** 同一套代码，资源名由 CDK 自动生成，互不冲突。production 的表和存储桶在删除栈时保留，表开启删除保护；staging 的会一起删除。
- **店主登录（Cognito）：** 每个阶段一个用户池：不开放自助注册，用邮箱登录，强制 TOTP MFA，Essentials 功能计划（托管登录页和多语言页面需要它；每月 10,000 名活跃用户以内免费）。托管登录域名是 `yijewelry-<阶段>-<账号ID>.auth.ap-northeast-1.amazoncognito.com`。API 是使用授权码流程的机密应用客户端，回调 URL 是网站域名下的 `/api/admin/auth/callback`，登出后回到网站的 `/`、`/zh/`、`/en/`。应用客户端密钥由 CDK 复制到 Secrets Manager，会话签名密钥由 CDK 生成；Lambda 只能读取这两个机密，不需要任何 Cognito 权限。production 的用户池在删除栈时保留并开启删除保护。没有自定义域名时，这些 URL 使用 CloudFront 的默认域名，CloudFormation 在创建分配后再创建应用客户端。
- **Stripe 密钥：** 机密 `yijewelry-<stage>/stripe-secret-key`（Secrets Manager，东京）。CDK 创建时放入随机值，店主在第一次部署后换成 Stripe 的密钥：staging 用测试模式的 `sk_test_…`，production 用正式的 `sk_live_…`（#4）。换好之前 Stripe 拒绝每一次结账（502 `payment_unavailable`）。已经启动的 Lambda 实例仍用启动时读到的值；要马上生效，修改一次函数的配置（例如在 Lambda 控制台改一下描述），让它换成新实例。

  ```sh
  aws secretsmanager put-secret-value --region ap-northeast-1 \
    --secret-id yijewelry-staging/stripe-secret-key --secret-string 'sk_test_…'
  ```

- **Stripe webhook：** 在 Stripe 后台（staging 用测试模式）的 Developers → Webhooks 添加端点：URL 是 `https://<网站域名>/api/payment-events`，事件选 `checkout.session.completed`、`checkout.session.expired`、`charge.refunded` 和 `refund.failed`。端点的签名密钥（`whsec_…`）放进机密 `yijewelry-<stage>/stripe-webhook-secret`，方法和 Stripe 密钥一样（换好之前每个通知都因签名不对被拒绝，Stripe 会在 3 天内不断重试）：

  ```sh
  aws secretsmanager put-secret-value --region ap-northeast-1 \
    --secret-id yijewelry-staging/stripe-webhook-secret --secret-string 'whsec_…'
  ```

- **邮件（SES）：** 有自定义域名时，每个阶段在 SES（东京）建一个域名身份：网站的域名本身（`staging.example.com`、`example.com`），发件人是 `Y&I Jewelry <noreply@网站域名>`，回复发到 `OWNER_NOTIFICATION_EMAIL`。CDK 在 Route 53 加上 Easy DKIM 的 3 条 CNAME 记录，以及 MAIL FROM 子域名 `mail.网站域名` 的 MX 和 SPF 记录，所以 DKIM 和 SPF 都和发件人的域名一致，DMARC 能通过。域名本身的 MX、SPF、DMARC 记录（邮箱用的）不归这个栈管理。Lambda 只能以这个身份发信。没有自定义域名时不发邮件，日志里只记录 `email_not_sent`，不含内容和收件人。
  - 新的 AWS 账号的 SES 在沙盒里：只能发给已验证的地址（包括身份域名下的地址），每天最多 200 封。正式上线前要申请生产访问（#4）。在那之前，发给顾客的邮件会失败，webhook 返回 503，Stripe 会重试。

- **自定义域名（可选）：** 设置了 `DOMAIN_NAME`、`HOSTED_ZONE_ID`、`HOSTED_ZONE_NAME` 时，会在 us-east-1 多部署一个证书栈 `YiJewelryCertificate-<stage>`，并在 Route 53 加上 A / AAAA 别名记录。不设置时使用 CloudFront 的默认域名（`*.cloudfront.net`）。

### 一次性准备（店主）

以下步骤需要 AWS 账号的管理员凭证，在本地执行一次（对应 #3）。

1. **CDK bootstrap**（两个区域都要）：

   ```sh
   npx -w @yi/infra cdk bootstrap aws://<账号ID>/ap-northeast-1 aws://<账号ID>/us-east-1
   ```

2. **部署权限栈**（GitHub OIDC 提供方和部署角色）：

   ```sh
   npm run build
   npx -w @yi/infra cdk deploy YiJewelryDeployAccess -c deployAccess=true
   ```

   如果账号里已经有 GitHub 的 OIDC 提供方，加上 `-c githubOidcProviderArn=<它的 ARN>`。部署完成后，输出里的 `DeployRoleArn` 就是下面要用的角色 ARN。这个角色只能被本仓库的 `staging`、`production` 环境使用，并且只能转而使用 CDK bootstrap 创建的角色。

   角色按 OIDC 令牌的主体（`sub`）识别本仓库。本仓库使用 GitHub 的不可变主体格式，带用户和仓库的数字 ID（`repo:alphaouyang2026@315845291/yijewelryjp-ec-site@1403220842`），这样仓库被删除后即使有人用同名重建，也无法冒用。这个前缀写在 `packages/infra/bin/app.ts`，可以用 `gh api repos/<owner>/<repo>/actions/oidc/customization/sub` 的 `sub_claim_prefix` 确认，也可以用 `-c githubSubjectPrefix=<前缀>` 覆盖。

3. **GitHub 设置**（仓库的 Settings）：
   - **Environments：** 创建 `staging` 和 `production`。给 `production` 设置 Required reviewers，部署前需要人工批准。
   - **每个环境的 Variables：**

     | 变量 | 内容 |
     | --- | --- |
     | `AWS_DEPLOY_ROLE_ARN` | 第 2 步输出的 `DeployRoleArn` |
     | `DOMAIN_NAME` | 可选。网站的域名，如 `staging.example.com`、`example.com` |
     | `HOSTED_ZONE_ID` | 可选。该域名所在的 Route 53 托管区 ID |
     | `HOSTED_ZONE_NAME` | 可选。托管区的名称，如 `example.com` |
     | `REDIRECT_DOMAIN_NAMES` | 可选。永久跳转（301）到 `DOMAIN_NAME` 的其他域名，多个用逗号分隔，如 `www.example.com`。必须在同一个托管区里；证书和 Route 53 记录会自动加上，路径和查询字符串保持不变 |
     | `OWNER_NOTIFICATION_EMAIL` | 可选。新订单通知发到的邮箱，顾客回复邮件时也发到这里。不设置时不发新订单通知 |
     | `ALERT_EMAIL` | 可选。告警和预算邮件发到的邮箱，可以和上面的相同。不设置时没有告警 |
     | `MONTHLY_BUDGET_USD` | 可选。整个 AWS 账号的月度预算（美元，如 `30`），需要 `ALERT_EMAIL`。只在 `production` 设置，否则同一件事会收到两封邮件 |

     设置 `ALERT_EMAIL` 并部署后，这个邮箱会收到 AWS 的确认邮件（每个阶段一封），**要点里面的链接，否则收不到告警**。预算邮件不需要确认。

     前三个域名变量要么都设置，要么都不设置；`REDIRECT_DOMAIN_NAMES` 需要它们都已设置。
   - **仓库级别的 Variable：** `DEPLOY_ENABLED` = `true`。在设置之前，部署 workflow 会直接跳过。

### 自动部署

`.github/workflows/deploy.yml`：合并到 `main` 后部署 staging；staging 成功后，production 的部署会等待 `production` 环境的审批。也可以在 Actions 页面手动运行（workflow_dispatch）。部署只通过 OIDC 换取的临时凭证访问 AWS，GitHub 里不保存长期密钥。

### 手动部署

本地有 AWS 凭证时：

```sh
npm run build
npm run diff -w @yi/infra -- -c stage=staging     # 查看变更
npm run deploy -w @yi/infra -- -c stage=staging   # 部署（证书栈也一起部署）
```

使用自定义域名时，先设置 `DOMAIN_NAME`、`HOSTED_ZONE_ID`、`HOSTED_ZONE_NAME` 这三个环境变量。部署完成后，输出里的 `SiteUrl` 就是网站地址，`AdminUrl` 是后台地址。第一次部署某个阶段后，按"后台登录 → 创建店主账号"创建店主账号。

## 告警与日志

设计见 [ADR 0014](docs/adr/0014-structured-logs-and-alerts.md)。

### 收到告警邮件时

告警发到 `ALERT_EMAIL`，邮件的说明里写着阶段（staging 或 production）。持续异常时只在开始时发一封，恢复时不发。

| 告警（名称里包含） | 含义 | 怎么处理 |
| --- | --- | --- |
| `FunctionErrors` | API 的 Lambda 函数超时、崩溃或无法启动，5 分钟内至少 1 次 | 先打开网站的 `/api/health`。打不开时多半是无法启动：看日志里的错误，常见原因是机密读不到或刚部署的版本有问题，后者重新部署上一个版本。能打开时是个别请求超时，查 DynamoDB 和 Stripe 当时是否有故障 |
| `ServerErrors` | 15 分钟内 API 有至少 3 次、并且占 5% 以上的请求返回 5xx | 用下面的查询看 `ERROR` 日志：`request_failed` 是程序错误；`payment_page_failed` 是 Stripe 不可用或密钥不对；`health_check_failed` 是连不上 DynamoDB |
| `PaymentEventFailures` | Stripe 的付款通知处理失败，5 分钟内至少 1 次，可能有付款没有入账 | 查 `payment_event_failed` 日志，按 `reason` 处理，见下表 |

| `reason` | 含义 | 怎么处理 |
| --- | --- | --- |
| `invalid_signature` | 签名不对 | 核对机密 `yijewelry-<stage>/stripe-webhook-secret` 和 Stripe 后台该端点的签名密钥。改正后让 Lambda 换成新实例，再在 Stripe 后台重新发送失败的通知。如果 Stripe 后台没有失败的通知，就是别人伪造的请求，不用处理 |
| `email_failed` | 邮件发送失败，付款已经入账 | 看同一请求的 `order_email_failed`。Stripe 会重投，恢复后自动补发。SES 还在沙盒里时，发给顾客的邮件都会失败（#4） |
| `exception` | 处理时出错 | 看 `error`。Stripe 会重投，偶发的错误会自己恢复；一直失败时修复后在 Stripe 后台重新发送 |
| `payment_not_applied` | 顾客付了款，但订单不存在或已过期。Stripe 不会重投 | 在 Stripe 后台按 `orderId` 找到这笔付款，联系顾客后退款，或重新安排订单 |

**预算邮件**：整个 AWS 账号本月的费用达到预算的 80%、100%，或预计会超过 100%。在 AWS 控制台的 Cost Explorer 按服务查看费用增长在哪里；是正常增长时，调高 `MONTHLY_BUDGET_USD` 后重新部署。

部署后可以手动触发一次告警，确认邮件能收到（告警名称在 CloudWatch 控制台查看）：

```sh
aws cloudwatch set-alarm-state --region ap-northeast-1 \
  --alarm-name '<告警名称>' --state-value ALARM --state-reason test
```

### 查日志

在 CloudWatch 控制台（东京）的 Logs Insights 选择名称里包含 `YiJewelry-<stage>-ApiLogs` 的日志组。production 的日志保留 3 个月，staging 保留 1 个月。

一个订单从下单开始发生的一切：

```text
fields @timestamp, level, message.event, @message
| filter message.orderId = "20261226120000-7KQ3"
| sort @timestamp asc
```

所有错误：

```text
fields @timestamp, message.event, message.reason, message.orderId, message.error.message
| filter level = "ERROR"
| sort @timestamp desc
```

- 正常的步骤是 `INFO`：`order_placed`、`order_paid`、`order_expired`、`order_shipped`、`order_cancellation_started`、`order_cancelled`、`order_refund_recorded`、`order_refund_failed`、`order_refund_failures_resolved`、`order_email_sent`。
- 日志里没有顾客的姓名、地址、电话、邮箱和结账令牌；要看顾客资料，用订单号到后台查。
- 没有自定义域名的部署不发邮件：`order_email_sent` 之前会有一条 `email_not_sent`。
