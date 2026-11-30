# 戊戌第四阶段：订单管理系统验收报告

2026年11月30日，伦敦。第四阶段订单数据库、可信服务端接口及私人订单界面已开发、测试并发布。**正式订单创建保持服务端关闭，正式付款、收款、自动授权继续关闭；生产订单为0。** 本报告区分隔离测试、生产只读核验与尚未验证事项，不把测试订单作为真实购买。

## 1. 前三个阶段前置验收

核对 main 基线 `1cd4cf9f52058257f859d0774e63750eaf976e3a`、原部署源码 `55d1b333991f4c3be6bbcf45db0311b44706fd33`、gh-pages 基线 `d2c0e704797bbf79a9e9185f3c887892291c9408`，建立 main/pages 两个回滚分支。读取前阶段报告、SQL、边缘接口及实际数据库。

第一阶段价格目录为USDT精确整数：基金19.9/399、估值14.9/299、宏观12.9/259、财富9.9/199，月度79.9/30天。基础40讲免费，专业第一讲免费试听，旗舰仍为基金经理课程。实际发布为基础40、基金0、估值0、宏观1、财富2，共43讲、6个收费SKU。目录启用状态与旧收款active状态分开，所有旧收款active仍为false。

第二阶段 `zb_access_enforced()=true`，本次真实匿名检查42讲免费、财富第2讲锁定，受保护正文/模型/下载按原服务端授权校验。第三阶段课程、会员、我的课程、账户及确认页已存在，本次复用。生产零会员记录，因此有效/到期会员和多来源权益只按隔离数据测试，不宣称真实会员生产全流程验收。已有认证邮件等限制保留。这些核心条件满足本阶段关闭式订单开发，不等于所有历史配置均已完成。

## 2. 实际完成功能

新增独立 order-management 接口、服务端订单命令、USDT快照、30分钟期限、状态日志、幂等映射、并发防重、长期权益防重、用户查询/取消、管理员最小查询/取消和SKU异常批量取消。新增私人 `/orders/`、`/order/`，个人中心及已登录导航加入我的订单。购买确认页查询服务端开关，正式创建与付款按钮均保持关闭。

没有开发真实地址、二维码、链上监听、支付确认、退款、销售统计、自动授权、钱包、充值、优惠或费用抵扣。旧历史模块不因本阶段被启用。

## 3. 订单数据库结构

沿用 `zb_orders`，增补版本4标识、唯一订单编号、不可变 catalog_snapshot、expires_at、status_changed_at、取消来源/原因/时间/操作人、过期原因/时间和来源。保留旧结构，不重写既有课程、用户或授权。

新增 `zb_order_requests`：用户+请求UUID主键，商品、对应订单、创建时间，用于所有重试标识的持久绑定。新增 `zb_order_events`：订单、前后状态、来源、操作人、原因和时间。两表仅追加，服务角色也无UPDATE/DELETE，触发器阻止修改历史。三张订单表均启用RLS，浏览器没有直接表操作或订单RPC执行权限。

## 4. 商品类型

只支持 lesson、series、monthly_membership，单订单单商品。仅发布后的专业付费讲次可创建单讲订单；免费、首讲试听和未发布讲次拒绝。整套限指定四套专业课程规划30讲；后续范围由服务端按系列生成，不沿用第一阶段只展示用途的旧范围开关。会员仅30天，不存在年/季/永久或多等级商品。

## 5. 服务端订单创建

Auth `/user`验证身份，JWT的sub/session_id与已验证用户匹配，再由数据库验证真实有效会话、账户状态。客户端仅提交sku及UUID请求标识；价格、账户、状态、时间等额外参数拒绝。事务锁定商品、读取catalog_enabled及正式价格、核对已发布状态和长期权益，再生成快照和订单。

生产 `orders_stage4.enabled=false`。使用已有真实有效会话在数据库调用list得到空列表，再直接调用create，确认返回ORDERING_CLOSED且订单仍为0。线上匿名create/list均401；未知paid动作400。已登录Edge完整链路使用隔离模拟Auth+真实SQL测试；本次没有真实浏览器登录会话可供重复验收，未把数据库会话核验扩大为生产浏览器下单通过。

## 6. 唯一订单编号

内部UUID独立于用户编号，用户编号为WX-加24位随机十六进制字符，数据库唯一约束。不含邮箱、时间戳或身份信息。查询仍要求真实会话及归属核对。不同连接并发返回相同有效订单，其他账户凭订单编号查询/取消均拒绝。

## 7. 价格快照

保存商品ID/SKU、名称、类型、系列/讲次及名称、正式售价和应付原子金额、USDT/6位精度、会员天数、授权范围、规划/发布数、商品版本及条款版本。bigint存储百万分之一USDT，不使用浮点数结算。约束校验金额为正、币种、快照与主表一致；触发器禁止改价、改范围、改期限、删除订单或修改版本。

隔离测试中将单讲目录从9.9调整为10，原订单仍为9.9；取消后以新请求创建的订单为10。该改价仅发生于隔离库，生产价格摘要完全未变。单讲费用不抵扣整套，会员费用不抵扣独立课程。

## 8. 30分钟期限

服务端clock_timestamp()创建，expires_at精确增加30分钟，timestamptz记录绝对时刻。用户请求时幂等物化过期状态，管理员列表即使未物化也按真实时刻投影已过期。无需新增收费服务或定时任务。到期不重新激活；新订单读取当时最新价格。

前端倒计时以服务端remaining_seconds结合performance.now()显示，到期再核验，不使用设备Date.now()判断业务期限。测试修改设备时钟不能延长倒计时。服务端到期测试只在隔离库替换函数中的时钟表达式推进31分钟，生产接口不存在时间覆盖参数。

## 9. 状态管理

版本4仅pending/cancelled/expired。数据库触发器及约束限制pending→cancelled或expired，禁止恢复或直接标paid/refunded。新建及每次真实转换写一条追加事件；重复取消/过期不重复记录。未来支付状态采用后续独立迁移方案，见操作文档，不在本阶段开放。

## 10. 重复购买

已获得有效商业单讲或覆盖该讲的长期整套权益时拒绝单讲；长期整套拒绝再次整套。部分单讲仍可按整套正式价购买，绝不抵扣。长期内部免费授权覆盖所选商品时拒绝；临时内部授权允许未来独立长期购买。有效月度会员可另购独立课程和主动选择下一次月度商品，但相同用户/商品只有一个待支付订单。真实续费授权不执行。

隔离测试覆盖商业单讲/整套、内部长期/限时、有效会员、已撤销权限和账户封禁/会话撤销。所有新版本订单均未生成课程或会员授权。

## 11. 幂等与并发

按用户事务级advisory lock、用户+商品唯一待支付索引、用户+请求标识唯一映射和数据库事务共同防重。不同标识复用同一有效订单，重试旧标识始终返回原订单，不能激活其终态。每小时新订单上限20，Edge另在独立RPC事务中对已验证用户执行30次/分钟限流，失败请求不因下单回滚丢失限流计数。

独立PostgreSQL17.12（与正式库相同版本）中12个独立连接同时创建同用户同商品订单，只得到一个订单ID及一条有效待支付记录。该真实并发测试纳入GitHub CI，不能将PGlite排队执行冒充并发证据。

## 12. 用户取消

只允许所属账户待支付订单，服务端检查当前状态和到期时间。合法取消保存操作人、来源、时间及原因，不删除历史。重复取消保持终态，其他用户取消404，过期不能恢复。管理员取消要求3至300字原因并写审计。隔离测试通过，生产没有订单，因此未执行生产取消写入。

## 13. 我的订单页面

独立orders/和个人中心订单入口，真实查询自己的版本4订单，按全部/待支付/取消/过期筛选，每页50条及翻页。展示编号、商品、类型、金额、时间、有效状态和详情入口。暂无订单显示真实空状态，不制造消费记录。未登录引导登录；返回目标只接受固定列表或严格格式的订单编号，不接受外站跳转。

## 14. 订单详情

展示不可变快照、课程/讲次、正式价和应付USDT、时间、状态、剩余时间及未来权益；终态移除取消选项并说明失效。最终付款按钮始终disabled，明确“不接受实际付款”。没有地址、二维码或交易信息。所有动态文本转义，隔离UI测试检查恶意商品名称不会注入HTML。

## 15. 最小管理员管理

现有后台增加订单查询，可按编号/用户筛选、查看快照和追加状态记录、按原因取消待支付。受控admin_cancel_product为紧急停用SKU提供批量取消及审计；不调整历史金额。普通用户接口不能进入管理操作。没有支付成功、退款或完整运营管理入口。管理员接口的角色/会话检查及取消审计在隔离库通过；生产浏览器管理查询本次未重新登录验证。

## 16. 数据库及RLS安全

实际生产核验：anon/authenticated对三张订单表SELECT/INSERT/UPDATE/DELETE均无权限，对订单RPC无EXECUTE；service_role对两张历史表无UPDATE/DELETE。所有函数security invoker、空search_path，内部对象完整限定schema。普通用户不会直接提交可信actor身份。

Supabase安全检查为31项“RLS开启无策略”INFO，代表本项目后台专用表默认拒绝浏览器；不是开放策略。另有既存泄露密码保护未开启WARN，本阶段未更改认证配置。没有新增管理员凭据、私钥或真实令牌到客户端/仓库；公开文件扫描通过。新接口独立于付款/授权端点。

## 17. 测试与正式隔离

PGlite内存库89项订单检查，单独PostgreSQL临时集群91项检查（含12连接并发），UI与索引/缓存检查23项；全套既有测试及CI通过。测试身份和合成历史购买仅在隔离库生成，用于验证商业权益来源；没有写进生产。

生产迁移前后订单/事件/幂等映射均0、会员0，课程/价格/授权摘要完全一致：课程94bf20738f59035d821bcab10bca382e，商品ee3d064da0abf1efd44ee34c2dda08e7，权益a9219bbd77e67b8701b0c4ebd29445de。没有订单付款数据、销售收入或测试课程授权进入生产。

## 18. 课程权限回归

正式匿名课程接口43讲：42讲免费、1讲付费锁定、无答案键泄漏。付费labs/tool/download均403；匿名summary/users/grant均401。三个公开家庭工具仍由服务端得到原模型一致结果；免费Excel返回有效ZIP；免费考试评分4/12正常。已有授权判断未改写。生产真实内部/会员多状态浏览器流程本次未重做，隔离授权回归继续覆盖。

## 19. 文件清单

实现提交共120个新增/修改路径，完整路径列在本报告末尾。主要变更为订单SQL/Edge服务、订单显示与路由、个人/管理员入口、购买确认的关闭开关、测试和操作文档。其余现有JS及生成HTML主要统一缓存版本20261130-stage4，保证所有入口复用同一个会话模块，未大规模重构或修改课程内容。验收报告另以文档提交保存。

## 20. 数据库迁移

已实际应用并核对登记：

- 20261130173518 orders_stage4_closed_management：扩展现有主表、新增幂等映射和状态日志、受控命令及默认关闭设置。
- 20261130173659 orders_stage4_immutable_history：收紧Supabase新表默认服务角色授权，增加历史不可修改触发器。

仓库supabase/migrations保留对应精确脚本，server/下保留测试引用版本。没有支付、回调、链上或退款模块迁移。私有release快照记录原约束及数量，不包含公开用户信息。

## 21. Git提交

应用实现：`3d1a8ccd2c2cf55bcf71f70cf201d2af45fd2653`。已逐一比较远端120个源文件与本地发布内容，零差异。

Pages发布：`1a591fe12cd2d36c883b38869ff16c03143fe963`。source-commit.txt实际返回上述应用实现提交。验收报告提交另保留在main，不改变已部署应用。

## 22. 正式部署

[源码CI46476109579](https://github.com/wuxufinance/wuxufinance/actions/runs/46476109579)成功，包括npm ci、生成一致性、全套测试和真实PostgreSQL并发测试。[Pages部署46476399652](https://github.com/wuxufinance/wuxufinance/actions/runs/46476399652)成功。

order-management边缘函数v1已ACTIVE，verify_jwt=false沿用项目自校验方式：代码验证Auth用户、JWT身份绑定和数据库真实会话，未绕过认证。部署SHA256：9d4c1c0a3caf92ec9fc4891a5c81d79928751e5b5a5d2bb1e16621b03a1ae8ad。course-access v5、finance-api v17、pricing-catalog v1未重新部署。正式orders/已由浏览器打开，未登录引导和noindex,nofollow/canonical已核对。

线上133/133个静态文件SHA256与发布源一致，0差异；source-commit.txt返回3d1a8ccd2c2cf55bcf71f70cf201d2af45fd2653。早先一次并行检查遇到单个页面临时503，随后完整133文件重检全部通过。

## 23. 网站回归、移动端及SEO

npm test全套通过。完整43讲课程审计818单元、1106表格、1394公式、186工具，issues为空。共享渲染器的代表表格和两行公式在浏览器实际显示，原家庭预算计算器90%+30%错误提示正确，恢复50%+30%后得到正常计算结果。

实际浏览器350px手机iframe中，内容宽335px、scrollWidth335px，无横向溢出；长课程名及399USDT完整显示，付款禁用。768px平板与桌面订单页检查通过。这是浏览器视口兼容测试，不冒充所有真机测试。

74个生成HTML标题/描述各自唯一，3726个站内链接校验、24个静态公式及71条公开sitemap均通过。purchase/orders/order私人页面noindex,nofollow且不进公开sitemap；静态HTML不含私人订单。API为private,no-store；GitHub Pages静态壳的HTTP缓存由托管平台控制，不以SEO或缓存设置代替身份校验。

## 24. 尚未配置、未开放及无法验证

正式下单和收款按要求未开放，真实待支付/取消/到期生产订单流程不执行，因此不称为生产交易全流程通过。没有创建生产测试用户/订单/购买权益。当前浏览器无现成登录会话，本次未完成真实账户登录后的订单/管理员页面UI操作；使用隔离HTTP测试及生产既有会话SQL验证作为分层证据。

没有真实注册、改密、邮件验证、找回密码、有效/到期生产会员、多台真实设备验收。SMTP尚未配置等原限制不在本阶段补造结果。第五阶段及以后付款、回调、自动授权/续费/退款/运营功能未开发。

## 25. 已知风险与限制

已下载文件、已返回正文、历史Git对象和第三方缓存不能追溯撤回，沿用前阶段已说明边界。现有泄露密码保护WARN仍存在。订单API依赖Supabase Auth和数据库可用性，故障时拒绝创建或访问私人信息，不用前端默认权益兜底。

过期采用请求时物化与有效状态投影，没有额外定时清扫；离线订单可保留数据库pending直到后续请求，但接口永不将其作为有效待支付订单返回，也不能用于阶段4支付或授权。未来若有收款必须增加支付侧到期验证及异常到账处理，不得仅依赖显示倒计时。未来开放前仍须重新安全验收，不能直接翻开关视为具备支付能力。

## 26. 可执行回滚

先用可信数据库连接执行操作文档中的关闭SQL，确认enabled=false、payments_enabled=false。保留现有课程保护为true。

前端回滚采用新的Pages提交，不删除历史：

```sh
git fetch origin
git worktree add -b rollback/orders-stage4 ../wuxu-orders-stage4-rollback origin/gh-pages
git -C ../wuxu-orders-stage4-rollback restore --source=origin/backup/before-orders-stage4-20261130-pages --staged --worktree .
git -C ../wuxu-orders-stage4-rollback commit -m "Restore safe pre-stage-four site"
git -C ../wuxu-orders-stage4-rollback push origin HEAD:gh-pages
```

等待Pages成功并核对source-commit与免费/付费保护。源码如需回退，用revert实现提交的方式保留审计。数据库扩展及关闭接口可安全保留；不DROP订单/历史，不用旧备份覆盖课程、用户或权益。如需结构回退，先核验版本4订单及引用为0，再由管理员单独制作反向迁移。详细操作边界见ORDERS-STAGE4-OPERATIONS.md。

## 27. 第五阶段建议与停止点

仅建议下一次独立任务重新审核支付配置、TRC20/ERC20链上验证、过期异常、精准到账核对与服务端幂等；必须先有隔离支付测试及新的正式开放条件。支付成功与课程/会员授权关联继续留待第六阶段。不以本报告授权进入第五阶段。

第四阶段安全可用部分发布后停止，等待所有者检查、验收和新阶段指令。

## 附录：实现提交完整文件清单

- `.github/workflows/pages.yml`
- `content/generated-pages.json`
- `content/public-content.mjs`
- `dist/about/index.html`
- `dist/access-client.js`
- `dist/account-admin.js`
- `dist/account-center.js`
- `dist/admin.js`
- `dist/app.js`
- `dist/auth-nav.js`
- `dist/auth-ui.js`
- `dist/bootstrap.js`
- `dist/commerce-admin.js`
- `dist/commerce-data.js`
- `dist/commerce-model.js`
- `dist/commerce-page.js`
- `dist/commerce-ui.js`
- `dist/course-content.js`
- `dist/courses.js`
- `dist/courses/foundations/index.html`
- `dist/courses/foundations/lesson-01/index.html`
- `dist/courses/foundations/lesson-02/index.html`
- `dist/courses/foundations/lesson-03/index.html`
- `dist/courses/foundations/lesson-04/index.html`
- `dist/courses/foundations/lesson-05/index.html`
- `dist/courses/foundations/lesson-06/index.html`
- `dist/courses/foundations/lesson-07/index.html`
- `dist/courses/foundations/lesson-08/index.html`
- `dist/courses/foundations/lesson-09/index.html`
- `dist/courses/foundations/lesson-10/index.html`
- `dist/courses/foundations/lesson-11/index.html`
- `dist/courses/foundations/lesson-12/index.html`
- `dist/courses/foundations/lesson-13/index.html`
- `dist/courses/foundations/lesson-14/index.html`
- `dist/courses/foundations/lesson-15/index.html`
- `dist/courses/foundations/lesson-16/index.html`
- `dist/courses/foundations/lesson-17/index.html`
- `dist/courses/foundations/lesson-18/index.html`
- `dist/courses/foundations/lesson-19/index.html`
- `dist/courses/foundations/lesson-20/index.html`
- `dist/courses/foundations/lesson-21/index.html`
- `dist/courses/foundations/lesson-22/index.html`
- `dist/courses/foundations/lesson-23/index.html`
- `dist/courses/foundations/lesson-24/index.html`
- `dist/courses/foundations/lesson-25/index.html`
- `dist/courses/foundations/lesson-26/index.html`
- `dist/courses/foundations/lesson-27/index.html`
- `dist/courses/foundations/lesson-28/index.html`
- `dist/courses/foundations/lesson-29/index.html`
- `dist/courses/foundations/lesson-30/index.html`
- `dist/courses/foundations/lesson-31/index.html`
- `dist/courses/foundations/lesson-32/index.html`
- `dist/courses/foundations/lesson-33/index.html`
- `dist/courses/foundations/lesson-34/index.html`
- `dist/courses/foundations/lesson-35/index.html`
- `dist/courses/foundations/lesson-36/index.html`
- `dist/courses/foundations/lesson-37/index.html`
- `dist/courses/foundations/lesson-38/index.html`
- `dist/courses/foundations/lesson-39/index.html`
- `dist/courses/foundations/lesson-40/index.html`
- `dist/courses/fund-management/index.html`
- `dist/courses/global-macro/index.html`
- `dist/courses/global-macro/lesson-01/index.html`
- `dist/courses/index.html`
- `dist/courses/personal-wealth/index.html`
- `dist/courses/personal-wealth/lesson-01/index.html`
- `dist/courses/personal-wealth/lesson-02/index.html`
- `dist/courses/valuation-modeling/index.html`
- `dist/finance-admin.js`
- `dist/finance-center.js`
- `dist/guides/bond-funds-losses/index.html`
- `dist/guides/gdp-stock-market/index.html`
- `dist/guides/household-balance-sheet/index.html`
- `dist/guides/household-budget-cashflow/index.html`
- `dist/guides/index.html`
- `dist/guides/inflation-purchasing-power/index.html`
- `dist/guides/interest-rates-asset-prices/index.html`
- `dist/index.html`
- `dist/inline-labs.js`
- `dist/internal-access-admin.js`
- `dist/membership/index.html`
- `dist/order-model.js`
- `dist/order-page.js`
- `dist/order/index.html`
- `dist/orders/index.html`
- `dist/payment-policy/index.html`
- `dist/platform.js`
- `dist/pricing-display.js`
- `dist/pricing/index.html`
- `dist/privacy/index.html`
- `dist/public-course-links.js`
- `dist/public-reader.js`
- `dist/public-tool-models.js`
- `dist/public-tools.js`
- `dist/public.css`
- `dist/purchase/index.html`
- `dist/robots.txt`
- `dist/terms/index.html`
- `dist/tools/annual-cashflow/index.html`
- `dist/tools/bond-price/index.html`
- `dist/tools/growth-rates/index.html`
- `dist/tools/household-balance/index.html`
- `dist/tools/household-budget/index.html`
- `dist/tools/household-cashflow/index.html`
- `dist/tools/index.html`
- `dist/tools/purchasing-power/index.html`
- `docs/ORDERS-STAGE4-OPERATIONS.md`
- `package-lock.json`
- `package.json`
- `scripts/build-public.mjs`
- `scripts/verify-public.mjs`
- `server/order-api.mjs`
- `server/order-index.ts`
- `server/orders-stage4-history-guard.sql`
- `server/orders-stage4.sql`
- `supabase/.gitignore`
- `supabase/migrations/20261130173518_orders_stage4_closed_management.sql`
- `supabase/migrations/20261130173659_orders_stage4_immutable_history.sql`
- `tests/orders-stage4.test.mjs`
- `tests/orders-ui-stage4.test.mjs`
