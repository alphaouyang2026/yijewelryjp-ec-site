# 所有页面的 HTML 都由 API 返回

ADR 0001 决定由 API 的 Lambda 把 meta 写入 HTML 外壳。原来打算只把首页、类别页、商品页的路径转给 API，其他页面仍从 S3 取外壳。实现时改为：除了 `/assets/*` 和 `/images/*`，CloudFront 把其他所有路径都转给 API。

- 不存在的页面、草稿和归档商品能返回真正的 404。以前任何路径都返回 200，搜索引擎会把“找不到页面”当成正常页面收录。
- 三种语言的每类页面不用各写一条 CloudFront 规则，`sitemap.xml` 和 `robots.txt` 也不用。
- 购物车、结账、订单页、后台的外壳可以在 HTML 里就声明 noindex，不用等 React 运行。

代价是这些页面也经过 Lambda。它们本来就要调用 API 才能显示，而且 HTML 和公开数据一样缓存约 60 秒，所以可用性和费用几乎不变。读取商品失败时返回 500 和原样的外壳，React 仍会显示错误页。

## 外壳放在 Lambda 的包里

部署时把前端构建出的 `index.html` 放进 Lambda 的包，不在运行时从 S3 读取：不多一次请求、一项权限和一种失败，外壳和写入它的代码总是同一个版本。带哈希的文件先上传，再更新 Lambda，旧文件不删除，所以缓存着的旧 HTML 也能用。

## 离开第一个页面后移除 meta

meta 只描述访客打开的第一个页面。手机浏览器分享时用的是 canonical URL，如果留着不管，从首页点进商品页再分享，发出去的会是首页的链接。所以 React 切换到别的页面时，移除 API 写入的这些标签（带 `data-page-head`），标题则由每个页面自己设置。不在浏览器里重写整套 meta：爬虫总是按 URL 重新请求页面，用不到。

页面标题因此在 API（`pages/application/page-texts.ts`）和前端的翻译资源里各有一份，端到端测试逐页检查两边一致。

## staging 不进入搜索结果

staging 是同一家店的副本，所有页面都带 `X-Robots-Tag: noindex`。不在 `robots.txt` 里禁止抓取：那样搜索引擎看不到 noindex，链接预览也没法在 staging 上检查。
