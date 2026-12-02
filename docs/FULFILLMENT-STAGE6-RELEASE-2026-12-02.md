# 戊戌第六阶段验收报告（2026-12-02）

结论：已实现关闭状态的自动授权、会员期限/续费、购买历史、异常补偿、退款权益规则及站内通知，并在可靠隔离数据库验证。NOWPayments真实商户、沙盒和正式退款验证器尚未配置，不能称为真实支付及自动授权业务已接通。正式下单、付款、续费和生产自动授权继续关闭。本阶段结束后停止，不进入第七阶段。

核心课程仍为**专业个人投资者与长期财富管理实战课程**，采用用户先前明确确认；本次上传模板中的基金经理旗舰旧描述不覆盖该决定。全部正式定价不变。

状态口径：实际完成=代码/结构已实现；模拟测试通过=独立数据库与模拟付款证据验证；生产只读/关闭验证=实际部署检查；真实商业业务验证=本阶段未进行，不以模拟结果替代。

| 序号 | 验收项目 | 结果与实际限制 |
|---|---|---|
| 1 | 前五阶段前置验收 | 原定价、权限、购买界面、订单、支付隔离测试全套通过。生产订单/支付/确认事件均0，支付off。第五阶段真实NOWPayments和主网付款仍未验证，仅满足本阶段隔离开发条件。 |
| 2 | 实际完成功能 | 持久授权队列、支付证据复核、单讲/整套长期授权、会员开通/续费/重开/到期、购买记录、补偿、退款权益与风险核对、通知和私人界面。生产处理关闭。 |
| 3 | 支付确认事件 | 复用阶段5唯一事件，提交事件时同一事务建立唯一任务；关联订单/用户/请求/转账。任务保存状态、次数、处理时间和脱敏错误，管理员不能制造付款凭证。 |
| 4 | 单讲授权 | 隔离测试通过：只开通指定讲次、无到期时间、其他讲次保持受限、同单重复100次仅一笔购买和权益。正文/文件继续使用原服务端统一权限检查。 |
| 5 | 整套授权 | 隔离测试通过：指定系列已发布及后续1至30讲、其他系列受限、长期有效、现价改变不改历史权益。 |
| 6 | 会员首次开通 | 隔离测试通过：以授权成功服务端时间开始连续30天，全站已发布专业课程及工具权限复用第二阶段。 |
| 7 | 有效会员续费 | 隔离测试通过：从当前已购结束时间顺延30天，不损失剩余天数；100次重复处理不额外加天。无自动扣款。 |
| 8 | 到期重新开通 | 隔离服务端时间推进测试通过：从新授权时间开始30天，不从失效旧日期顺延，不补缴中断期。 |
| 9 | 到期管理 | 服务端实时期限检查，不依赖过期任务或设备时间。到期停止会员范围访问；免费课程、独立购买和内部授权仍有效。合法已下载文件不能远程收回，界面已说明。 |
| 10 | 会员并发控制 | PostgreSQL17.12、12真实连接测试通过：重复工作不重复购买，两笔独立核验会员积压事件按顺序得到连续60天。测试库为构造积压临时放宽一个pending订单索引，生产索引保留，非生产重复下单功能。 |
| 11 | 多重权益 | 到期与退款测试通过：保留其他合法单讲、整套、会员或内部来源，课程卡片继续复用第三阶段去重显示。 |
| 12 | 内部账户保护 | 免费内部授权与商业购买分开；会员到期不影响有效内部授权。退款仅按购买entitlement_id处理，不按用户批量撤销。 |
| 13 | 自动授权事务 | 在同一数据库事务内建立权益/购买/会员历史/完成状态/审计。隔离触发器注入购买失败，权益与完成状态回滚，付款保留。 |
| 14 | 幂等 | 订单、事件、购买、授权引用唯一，事务锁及数据库约束防重。100次重复和12连接处理通过，不重复延长会员。 |
| 15 | 异常补偿 | 自动最多8次、指数延迟至1小时、最终held；持久错误和审计。账户异常8次后人工核对，恢复后重试成功，无重复付款。支付重新核验失败不授权。 |
| 16 | 购买记录 | 独立购买快照、金额、网络、付款及授权时间、期限、状态与退款状态，关联可信事件。内部授权/未付款订单不显示为商业购买，测试记录显式隔离标识。生产记录0。 |
| 17 | 会员历史 | 复用会员汇总，新建每单30天周期历史，记录首次/续费/重开、原期限、授权时刻、新期限及撤销信息，不覆盖旧记录。 |
| 18 | 退款后权益 | 单讲/整套仅撤销对应权益，独立单讲保留；完全未使用最后未来会员周期可安全处理。已用、部分/复杂会员退款保持人工核对；超额部分退款只记资金核对、不撤销课程。均隔离模拟，真实资金退款0。 |
| 19 | 支付授权结果页 | 新/result/，区分未付款、已确认待授权、失败、完成、风险核对、退款/撤销；不引导重复付款，成功有学习/购买记录/会员入口。 |
| 20 | 我的课程更新 | 继续从服务端权限目录/学习记录读取，加入刷新权益；不使用LocalStorage模拟购买或会员。隔离权限测试通过，真实生产付款后跨设备流程未验证（无真实付款）。 |
| 21 | 会员中心 | 增加最近50笔会员历史、首次开通、已购期限及服务端续费预览，连续未来周期正确汇总，撤销/空档不误算。正式购买和续费禁用。 |
| 22 | 站内通知 | 业务记录幂等投影开通/续费/重开、授权延迟、3天内到期/到期和权益处理；通知故障不回滚授权，重试恢复测试通过。邮件未配置/未发送。 |
| 23 | 最小管理员补偿 | 数据库实时角色校验后查询任务/历史/关联及核对说明、排队重试，不能手填付款成功、金额或新增商业权益。生产重试关闭，非完整运营后台。 |
| 24 | 数据库迁移 | 20261202081415_fulfillment_stage6_closed已应用；新增6个后端表，会员添加fulfillment_version，订单增加严格受控completed转换，保存原函数/约束私有快照。 |
| 25 | RLS/服务端安全 | 6表RLS启用，anon/authenticated直接授权0，worker执行权false；SQL函数security invoker、空search_path。Auth/session/sub校验，用户不选账户、时间、付款/授权状态。生产worker/切测试模式被拒绝。 |
| 26 | 测试生产隔离 | PGlite及本机临时Postgres使用合成用户/订单/支付/授权/退款/通知；生产6表均0、课程及授权哈希不变。测试入口、时间推进和故障注入不部署生产。 |
| 27 | 正式开关关闭 | fulfillment_stage6=production/off，payments_stage5=off，orders_stage4.enabled=false/payments_enabled=false，真实地址及续费入口关闭。客户端不能切环境。 |
| 28 | 测试环境/覆盖 | 全套npm test、真实订单/支付/授权并发测试通过。新增授权105项、UI19项、真实12连接授权110项。NOWPayments真实沙盒/主网付款/实际退款/正式付费授权均0。 |
| 29 | 文件清单 | 见报告末尾；HTML共同资源版本更新为20261202-stage6，无课程正文/模型源码改动。 |
| 30 | Git提交 | 应用68639d86e9e471595f9b68cf98e70436d8d55010；Pages 00abe76ef14ca791824329ce5959d54d138d8de3。基线备份分支保留。 |
| 31 | 正式部署 | 数据库迁移20261202081415、fulfillment-service v1及第六阶段静态页面已发布。GitHub应用CI与Pages构建/部署成功，141个正式文件SHA256匹配。正式交易及生产自动授权保持关闭。 |
| 32 | 原有功能回归 | 43课程/818单元/1106表格/1394公式/186工具完整私有审计问题0；78静态页/71公开sitemap/3826内部链接问题0。手机350px、平板768px、桌面；表格、多行公式和预算错误/恢复浏览器实测通过。 |
| 33 | 未完成与原因 | 真实NOWPayments商户/沙盒、生产支付证据及退款验证器、正式调度、生产真实认证后购买/续费全链路未配置或未验证。复杂会员退款仅人工核对，未擅自制定实际退款金额/消费者政策。 |
| 34 | 需配置 | 实际经营主体适用地区/KYB和课程业务接受性、NOWPayments沙盒及安全密钥配置、直接USDT订单规则/最低金额/费用、可信链节点、真实退款结果与政策、未来任务调度。请勿向聊天或公开仓库提交密钥。 |
| 35 | 风险与限制 | 模拟不是主网；正式处理刻意off，无live开放路径。现有泄露密码保护WARN仍存在；邮件未配置。历史订单/确认事件保留，重组须人工核对及有依据的权益处理，不批量删权限。历史界面最多50笔，未开发完整运营后台。 |
| 36 | 回滚 | 前端可revert Pages提交00abe76ef14ca791824329ce5959d54d138d8de3，恢复上一版本；两备份分支和私有原函数/约束快照可用。保留业务历史，存在新购买时采用前向修复。详见运行说明。 |
| 37 | 第七阶段建议 | 用户验收并另下指令后，再做最小权限运营后台、受审异常处理、分页审计与明确商户配置；第八阶段才考虑正式收款。本次未开发第七/八阶段。 |

## 生产数据完整性与安全证据

- 课程哈希94bf20738f59035d821bcab10bca382e；商品哈希ee3d064da0abf1efd44ee34c2dda08e7；授权哈希a9219bbd77e67b8701b0c4ebd29445de，迁移前后一致。
- 新任务/购买/会员周期/授权历史/权益核对/站内通知均0记录，生产没有测试授权或假消费。
- 生产SQL执行worker及将授权模式改为isolated_test均拒绝，异常事务回滚。
- 安全顾问44条后端专用RLS默认拒绝INFO，1条开发前已有Leaked Password Protection Disabled WARN，无新增WARN/ERROR。[密码保护说明](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection)。
- 生产已登录账户及跨设备付费学习未使用真实用户重测；隔离Auth/session/角色、越权与资源权限检查通过，不能把它描述成真实商业付款闭环通过。

## 运行与回滚方法

[FULFILLMENT-STAGE6-OPERATIONS.md](FULFILLMENT-STAGE6-OPERATIONS.md)包含表结构用途、事件/事务、重试、并发测试口径、退款边界与关闭/恢复方法。

## 新增及修改文件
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
- `dist/auth-utils.js`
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
- `dist/fulfillment-model.js`
- `dist/fulfillment-page.js`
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
- `dist/notifications/index.html`
- `dist/order-model.js`
- `dist/order-page.js`
- `dist/order/index.html`
- `dist/orders/index.html`
- `dist/payment-model.js`
- `dist/payment-page.js`
- `dist/payment-policy/index.html`
- `dist/payment/index.html`
- `dist/platform.js`
- `dist/pricing-display.js`
- `dist/pricing/index.html`
- `dist/privacy/index.html`
- `dist/public-course-links.js`
- `dist/public-reader.js`
- `dist/public-tool-models.js`
- `dist/public-tools.js`
- `dist/purchase/index.html`
- `dist/purchases/index.html`
- `dist/result/index.html`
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
- `docs/FULFILLMENT-STAGE6-OPERATIONS.md`
- `docs/FULFILLMENT-STAGE6-RELEASE-2026-12-02.md`
- `package.json`
- `scripts/build-public.mjs`
- `scripts/verify-public.mjs`
- `server/fulfillment-api.mjs`
- `server/fulfillment-index.ts`
- `server/fulfillment-service.mjs`
- `server/fulfillment-stage6.sql`
- `supabase/migrations/20261202081415_fulfillment_stage6_closed.sql`
- `tests/fulfillment-stage6.test.mjs`
- `tests/fulfillment-ui-stage6.test.mjs`
- `tests/helpers/payment-db.mjs`

## 发布前状态与发布阻断（历史记录）

- 本地全套测试通过：授权105项、UI19项，真实PostgreSQL12连接授权110项；旧订单91项、支付107项并发通过，完整课程审计问题0。
- 生产数据库迁移20261202081415及fulfillment-service v1已部署；所有新增业务表0记录，生产授权/支付off，原课程/商品/授权哈希一致。
- 实际生产接口验证：健康查询200/off、未登录购买记录401、未开放worker动作400、旧支付回调503/PAYMENTS_CLOSED，私人响应no-store。
- 实际生产免费/付费保护回归：43讲目录、42免费、1付费锁定；付费实验/工具/下载403；匿名管理401；三项公开模型结果匹配，免费Excel返回ZIP，测验评分正常。
- **第六阶段静态页面尚未发布，未生成第六阶段Git提交，未运行其GitHub CI，也未进行正式静态文件逐一比对。** 当前正式前端仍是Pages 3614a4999d235bef95454ed4a6b9dc436450ac2d，source 5f565e8151a0676e7b50b44a831acfb498e68084。
- 自动审批两次拒绝GitHub树写入：理由为此前用户要求第五阶段结束停止，而本轮上传附件未被其认定为解除停止条件的聊天授权。已读取附件第六阶段指令核对，仍被要求获得明确聊天确认；没有改用其他路径绕过。
- 等待用户明确确认“继续第六阶段并发布已验证的安全部分，正式支付保持关闭”后再进行剩余发布和正式前端核验。没有进入第七阶段。

## 发布前重新检查与验收（2026-12-02，历史记录）

验收结论：**隔离功能与安全关闭检查通过；正式前端发布验收尚未完成，不能标为第六阶段已全部上线。** 本轮仅重新检查，未尝试绕过自动审批发布，也未修改生产配置或用户业务数据。

- 重新运行完整 `npm test` 通过；授权105项、UI19项；重新运行真实PostgreSQL12连接授权110项通过，真实付款与生产新增授权均0。
- 重新审计完整课程导出：43讲、818单元、1106表格、1394公式、186工具，问题0。导出对应的生产课程哈希未变化。
- 生产数据库复核：orders/payments/jobs/purchases/periods/notifications全部0；课程、商品和既有权益三项哈希与基线一致。
- production/off、订单关闭、付款关闭、生产自动授权关闭保持不变；数据库时区UTC；新增6表RLS启用，客户端表授权0，授权函数无SECURITY DEFINER或浏览器执行权；私有回滚快照存在。
- 正式四套专业课程单讲/整套定价与批准值一致；会员79.9 USDT/30天；唯一核心课程personal-wealth；checkout=false。
- 正式首页、课程中心、会员中心、我的订单、订单详情、支付页、学习入口HTTP200。
- 正式source仍为5f565e8151a0676e7b50b44a831acfb498e68084，main仍0a7d6296db169f18d90d7f4e6c3fa27e5e180688，Pages仍3614a4999d235bef95454ed4a6b9dc436450ac2d；没有第六阶段Git提交或GitHub CI结果。
- `/purchases/`、`/notifications/`、`/result/` 当前正式HTTP404，属于尚未发布，而非已上线页面验收通过。
- 生产保护回归通过：42免费课程、1付费课程锁定，付费实验/工具/下载403，匿名管理401；免费Excel、测验及3项公开计算器服务正常。
- 本轮没有重新进行浏览器手机操作；上轮相同源码的350px/768px界面验证仍作为本地记录，不冒充正式移动端验收。

### 发布前要求的确认（用户现已确认）

允许把第六阶段已经验证的源码与私人页面提交至现有GitHub仓库并部署现有网站；**正式下单、收款、会员续费及生产自动授权全部继续关闭，不进入第七阶段**。此前GitHub写入被自动审批拒绝，理由为尚缺解除第五阶段停止条件的明确聊天确认。

NOWPayments商户/KYB、真实沙盒/主网、正式退款政策和验证器、正式调度仍属后续配置与验证事项；本次关闭状态发布不要求提交商户密钥或批准任何真实资金操作。原有泄露密码保护WARN仍按风险记录保留，未声称已修复。

## 用户发布确认

用户已在聊天明确确认：“确认发布，正式交易保持关闭”。此前自动审批所要求的确认已取得，开始提交及部署已验证的第六阶段安全部分；正式下单、收款、续费和生产自动授权继续off，不进入第七阶段。实际发布提交与验证结果将在发布后追加。

## 最终发布验收（用户明确确认后）

**已完成安全部分发布；正式交易和生产自动授权均保持关闭。** 前面的404、未提交及审批阻断为发布前历史状态，现已由本节结果更新。

- 用户确认：“确认发布，正式交易保持关闭”。
- 应用提交：`68639d86e9e471595f9b68cf98e70436d8d55010`。
- Pages提交：`00abe76ef14ca791824329ce5959d54d138d8de3`。
- [应用CI成功](https://github.com/wuxufinance/wuxufinance/actions/runs/46843932750)：完整测试、订单/支付/授权真实数据库并发、构建及生成文件一致性通过。
- [Pages构建和部署成功](https://github.com/wuxufinance/wuxufinance/actions/runs/46844224928)。
- 正式141个文件逐一SHA256比对，问题0；source-commit.txt为68639d86e9e471595f9b68cf98e70436d8d55010。
- /purchases/、/notifications/、/result/正式HTTP200，noindex,nofollow，加载对应模块；私人数据仍需账户身份核验，不在公开HTML中。
- 正式四套专业课程价格及79.9 USDT/30天会员正确，核心课程personal-wealth，checkout=false。
- 生产订单/支付/购买/任务/会员周期/通知均0；支付off、授权off、订单创建false；课程、商品、既有授权哈希与基线一致。
- 发布后原有课程保护/公开工具/免费文件/测验回归通过，未生成测试生产数据。
- 正式浏览器交互复验受浏览器工具URL策略限制，未完成本次线上交互/真实登录复验；未绕过限制。正式文件、HTTP、API与数据库验证已完成，移动端及交互以先前相同源码的隔离浏览器测试为证，不冒充正式认证后测试。
- NOWPayments真实商户、真实沙盒/主网付款及退款验证、正式任务调度仍待配置。模拟结果不等同真实商业流程验证。没有进入第七阶段。
