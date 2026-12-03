# 戊戌第七阶段开发及部分发布验收记录（2026-12-02）

## 2026-12-03最新只读发布记录（优先于下方历史状态）

本次用户确认“不影响使用就可以”后，保留现有网站页面、原operations-service v2和全部业务写命令。广泛替换zb_ops7_command的迁移以及替换完整原Edge服务仍被自动审批拒绝，均未强行发布。

采取实质缩小范围的实现：

- 已应用迁移 `20261203095503_operations_stage7_readonly_reports`（对应server/operations-stage7-readonly-reports.sql），仅更新查询投影、统计、索引并新增受保护只读查询/本账户公告查询函数；不替换业务写函数，不应用cutover。
- 已新增独立 `operations-readonly-service` v1，ACTIVE，bundle SHA256 `6198443b1ff66b924dcac6512337f77d20841c96fc4e1c567cad1c0d3e13d87a`。仅支持session、config、statistics/dashboard、list/detail、announcements；没有密码、MFA绑定、价格、角色、授权、退款或系统开关写路由。保留现有operations-service v2。
- 原生产管理命令 `zb_ops7_command` 发布前后定义MD5均为 `e2d29e9c609eb1420c05e458911bc3da`，确认未被替换。新增RPC仅service_role可执行，浏览器anon/authenticated无直接执行权限。
- 新增44项只读数据库测试、21项只读HTTP边界测试通过；验证不支持的写操作在进入数据库前拒绝，角色由数据库实时核验，MFA要求和用户/会话绑定保持。2026-12-03完整npm test本地通过，43课课程审计issues=[]；线上课程、工具、下载与评分回归通过。云端CI运行仍未确认，不能将本地通过写作云端CI通过。
- 正式模式保持operations=read_only，orders=false，payments=off，fulfillment=off；商品行哈希与升级前一致，正式订单/支付/购买记录仍0。
- 前端gh-pages仍为第六阶段 `00abe76ef14ca791824329ce5959d54d138d8de3`。新版后台界面和用户端公告组件尚未发布；真实管理员浏览器/MFA/移动端验收未完成。不能将API及SQL发布写成新后台界面已上线，不能将本阶段整体标记通过。
- 新增客户端代码对查询使用独立只读接口，既有管理/MFA调用仍指向原服务；该客户端路由调整仅保存于源代码，尚未部署前端。
- 含退款累计额度等写命令改进的 `operations-stage7-reports-notices.sql` 仍为未批准的待发布文件。不得用该整包文件重放本次只读发布。原来的“补充后端整体未发布”状态仅为历史，现已有上述实质只读部分发布。
- 回滚：现有operations-stage7-rollback.sql已补充撤销新只读RPC及本账户公告RPC的service_role执行权限，可停用独立只读Edge；保留数据与历史，不删除课程、用户或财务记录。该回滚用于关闭新增入口，不声称已还原全部索引或完成物理数据库恢复。

线上独立接口GET=200，统计及本账户公告匿名查询=401，价格/角色/授权/退款/MFA写请求=400。Supabase安全审查仍只有既有的泄漏密码保护关闭warning，未擅自变更安全套餐。

以下39项及“生产补充发布待确认”段保留2026-12-02历史背景；与本节冲突时，以本节实际只读发布记录为准。真实支付、真实退款、管理写操作切换仍不在本次发布范围。

结论：部分完成，不能标记为第七阶段整体通过。新增只读数据库结构及受保护查询接口已发布；新版界面、管理写操作、旧接口权限切换尚未发布。正式下单、支付、自动授权、会员续费和资金退款继续关闭。未进入第八阶段。

核心课程采用用户最后明确确认的“专业个人投资者与长期财富管理实战课程”；基金经理课程保留独立课程及19.9/399 USDT价格。本次没有重命名课程或更改既定价格。

| 验收项目 | 实际结果与状态 |
|---|---|
|1. 前六阶段前置验收|商品目录、权限、第三阶段界面、订单与快照、第五/六阶段隔离测试均有现有代码与测试。真实支付未验收：NOWPayments初始IPN验签通过但返回409，原因未进一步确认；真实到账、生产授权、真实续费不得标记完成。因此只允许本次隔离开发与只读部分发布。|
|2. 本阶段实际开发|新增统一运营界面、服务端查询及管理命令、12项权限、审计、价格历史、内部备注、退款审核、公告登记、草稿登记、统计与CSV导出。可执行管理命令在隔离数据库测试，生产保持read_only。不能将代码完成等同于全部业务上线。|
|3. 后台地址|现有 https://wuxufinance.github.io/wuxufinance/admin.html 保留。新界面目标 operations.html 已写入源代码，尚未部署至gh-pages，不能宣称该新地址已可用。API为项目functions/v1/operations-service，已ACTIVE v2。|
|4. 管理员认证权限|Auth服务核验token的真实用户，绑定sub及session_id，数据库实时检查会话、账户状态、admin角色和逐项权限。普通/内部身份不自动获得管理权限。新权限仅作用新接口；旧接口统一权限切换在待验收脚本，未应用，不能宣称旧后台已全部完成分权。高风险新操作需要密码重新认证、原因、确认、UUID请求及版本校验；临时会话局部退出。|
|5. 仪表盘|真实数据库聚合用户、课程、会员、订单、付款、任务、零销售、未知费用等；源代码已实现，SQL已在正式库只读验证。新前端浏览器实测未通过。|
|6. 用户管理|分页、搜索、状态及日期/结构化筛选接口；UI基本搜索/状态/用户ID、详情和关联记录。账户限制/恢复及角色操作隔离测试通过，生产新写操作关闭。新增用户角色、邮箱验证、内部身份、商业购买、会员状态与UTC日期筛选UI；完整跨模块关联筛选仍待补齐，真实管理员登录查询未实测。|
|7. 内部账户|身份独立于授权，单讲/整套/全站、起止时间、长期、显式撤销；取消身份不会暗中撤销授权，必须逐条确认。测试未计入商业销售，生产未改动真实用户。|
|8. 课程讲次|五体系、真实发布数、核心标记、讲次元数据、单元与题数、草稿登记。基础旧数据缺少series时归一为foundations，正式SQL复查40基础+2试听+1付费=43。完整课程发布校验、资源关联编辑及新旧课程编辑流程接续尚未完成，不允许执行待验收切换脚本。原富文本编辑器保留。|
|9. 商品管理|查询、启用/停用、名称简介、合法讲次商品同步命令；正式写关闭。三个商品类型沿用真实数据，无购物车或其他会员。新建任意商品入口未提供，合法讲次复用同步函数。|
|10. 价格管理|精确整数六位USDT、版本检查、历史追加、操作人原因、免费边界；隔离库测试负数/小数原子值/旧版本被拒绝。旧订单199保持不变，新订单使用测试新价201，真实价格未变。修改整套商品的单讲参考价联动及未来讲次定价工作流尚待专门验收，不能开放该能力。|
|11. 会员|商业会员、到期、7日内到期及开通/续费历史查询；不提供直接延长商业期限的命令。内部授权分开。正式续费关闭。已补充“到期且未撤销商业周期、无间断续接”口径的续费率及会员日趋势SQL；分母为零时不显示比率。补充迁移被自动审批拦截，尚未生产发布；非零会员队列样本仍待专项验证。|
|12. 订单|正式订单查询、快照及状态；合法待付取消命令复用第四阶段。有效期仍30分钟。新UI关联链路与全部高级筛选未完成实测；不能修改金额或伪造付款。|
|13. 支付|仅TRC20/ERC20；只读请求、金额、费用、地址、交易事件和最终性。生产没有请求，不展示虚假记录。服务商未通过真实到账验收。|
|14. 支付异常|真实异常表查询、内部备注、重新核验待核对说明。生产重新核验不执行、不改到账结果；真实服务商补偿查询连接尚未完成。|
|15. 权限|商业/内部/手工来源区分；商业权益撤销通过新内部撤销命令被拒绝。第六阶段权益表保护继续有效；实际用户权益未变。|
|16. 授权补偿|隔离模式可调用第六阶段受控排队逻辑；生产工作器仍off，只记录待核对说明，不授予权益。第六阶段完整重试/事务/幂等测试保留；本阶段没有生产补偿验收。|
|17. 退款审核|登记、pending→reviewing→approved→awaiting_execution或拒绝，非法completed被拒绝。隔离测试审批不移动资金、不撤销已购权限。真实退款执行/完成状态不存在管理员普通编辑入口。已补上订单级串行累计审核额度检查，重复申请超出原购买金额被隔离测试拒绝；超额款退款明确拒绝，需服务商核实流程。补充命令迁移未获生产批准，因此不能声称此限制已在生产更新。|
|18. 经营统计|UTC日期范围、用户增长、销售结构、课程金额、网络、订单状态、异常、任务。仅live购买/支付；模拟购买不计收款。补充趋势/网络/课程图表已编码；会计统计及未分配资金完整总账仍未实现。补充SQL未生产发布。|
|19. 财务口径|正式销售收款使用已产生商业购买的订单快照金额；退款仅有核实依据的应用记录；商户费用缺失返回null，净收款null。超额独立统计。不能将此窄口径等同于完整到账总账、会计收入或利润；未匹配资金总账和全部退款会计口径待完善。未提供USDT法币估值。|
|20. 图表|订单、商品结构、会员类型、支付异常、任务状态条形图；新增增长/销售收款、会员开通/续费、每日有效会员/到期周期趋势SVG及网络/课程比较。几何计算仅供显示，后台金额仍为整数；DOM测试不替代真实浏览器图表验收。补充数据源SQL待批准。|
|21. 导出|受控500行、筛选/偏移、重新认证、审计，个人信息额外export_pii权限；防CSV公式注入和引号/换行破坏。模拟测试通过。正式合法管理员实际下载未验证。无完整业务大批量导出。|
|22. 通知|公告登记、适用范围、发布标志、现有真实业务通知查询。已补充绑定真实用户会话、按all/internal/有效商业会员过滤的公告读取函数及独立用户端通知组件，测试普通/内部受众边界且不返回管理员信息。生产补充迁移与API v3待批准，用户端组件未发布，不能将published字段等同于已投递。定时提醒调度未整合；SMTP未配置、没有发送邮件。|
|23. 任务日志|现有授权任务、回调处理结果、登录日志和新处理说明的安全投影；没有导出原始回调或密钥。所有任务类型的统一关联运行日志尚未完整实现。|
|24. 审计|新管理成功操作记录前后状态、原因、actor/session/request、结果及时间；失败写入既有脱敏安全日志；导出记录行数/范围。审计/价格/备注禁止更新删除。声明365天最少保留策略，未建立自动清除任务。旧操作继续其原审计，统一历史关联尚待整合。|
|25. 配置|只读展示订单/支付/授权真实开关及固定规则；品牌/维护说明登记命令和紧急停止命令已编码，生产管理写关闭。没有开启正式收款命令，也不能提交任意settings键或密钥。配置与公开站点展示联动未完成。|
|26. 正式关闭验证|orders_stage4.enabled=false；payments_stage5.mode=off；fulfillment_stage6.mode=off；operations_stage7.mode=read_only。正式订单、支付、购买、退款审核记录均0。|
|27. 迁移|20261202180020_operations_stage7_read_only；20261202180200_operations_stage7_foundation_metadata。后者修正旧基础课series缺省的统计归属，没有改变正文。operations-stage7-reports-notices.sql补充迁移被自动审批拒绝，尚未应用，API v3也未部署。operations-stage7-cutover.sql未执行；它会退休旧管理命令，因此必须先完成课程编辑接续及浏览器验收。|
|28. RLS与服务端|7个新增表均RLS开启，anon/authenticated无直接表权限；新RPC无浏览器执行权限。函数SECURITY INVOKER、search_path空、安全投影及绑定查询参数。Edge verify_jwt=false由函数自行调用Auth验证，未登录线上401。生产真实管理员成功会话未验证。|
|29. 环境隔离|PGlite和本地独立PostgreSQL测试，合成用户/交易，不在生产造单。真实PG8连接测试价格版本和相同请求并发各仅一次提交。生产read_only从数据库拒绝管理写，不是仅隐藏按钮。|
|30. 文件清单|见本文件下方完整清单。旧用户端改动主要为一致的缓存版本标识；新增MFA会话接收只影响认证流程，不提供客户端角色依据。|
|31. Git|开发前main cc991c618bf8033eedbf0bcece394f85738d9979；首版实现提交9f12af01157c16a56302c02b7e99c1f13c1d11af。最终补充提交为承载本报告当前版本的Git提交，可用git log -1 -- docs/OPERATIONS-STAGE7-ACCEPTANCE-2026-12-02.md核对；回复会给出最终编号。|
|32. 部署|数据库只读增量和operations-service v2已发布；新界面及cutover未部署。gh-pages仍00abe76ef14ca791824329ce5959d54d138d8de3（第六阶段），不能宣称第七阶段前端已上线。|
|33. 用户端回归|线上43目录、42免费、付费正文锁定，付费实验/工具/下载403，匿名个人/管理员接口401，三个公开工具、免费Excel ZIP和评分4/12正常；本地完整既有测试及课程审计复跑。真实注册登录、管理员会话和移动浏览器本轮未实测。|
|34. 后台测试|97项数据库边界、22项业务/财务隔离（8真实连接版本24项）、30项模型/API安全、10项DOM集成测试。非零财务统计专门在一次性本地库中临时关闭写入触发器构造LIVE标签聚合样本，测试超额款不计销售、费用扣除、审核不等于真实退款；该样本不是任何真实链上付款，未连接生产库。DOM不等于浏览器；MFA真实绑定/验证、桌面平板手机与弹窗实测均未通过验收。完整npm test本地通过。GitHub API查询首版提交没有返回CI运行，不能宣称云端CI通过；最终提交状态另行核查。|
|35. 未完成原因|浏览器先报预览连接拒绝，继而URL安全策略禁止继续控制，停止该路径；因此不能验证界面、真实管理员MFA或完整发布。另有真实服务商未验收、课程编辑接续、完整跨模块筛选/关联、任务统一关联日志、非零会员队列和未分配资金总账等实现/验证缺口，不能仅归因于浏览器。统计/公告/退款限额补充代码本地通过但生产迁移被自动审批拒绝，需要用户对该具体后端增量发布明确确认。|
|36. 仍需用户信息|确认之前截图暴露的NOWPayments API Key已撤销更换；切勿在聊天提供新密钥或管理员密码。之后在受保护界面由本人完成MFA绑定和实际管理员验收。商户经营主体/KYB与适用业务地区仍需在未来合规验收中确认。无需转账、无需现在开放交易。|
|37. 风险限制|本阶段整体不通过；新API只读可用不等于新后台运营可用。泄漏密码保护仍关闭（Supabase既有warning），未擅自变更收费或安全套餐。IPN409未解决、密钥轮换未验证、MFA生产未验证、旧接口分权未切换，均阻止正式商业化。|
|38. 回滚|本次未切换前端/旧管理RPC，无需回退用户网站。执行server/operations-stage7-rollback.sql撤销service_role新命令执行权限并保持read_only；保留全部审计和历史表，不删除用户/商品/课程/财务记录。新增API可在Supabase控制台停用；保留原函数快照。若未来执行cutover，需另做完整恢复演练，不能直接用此只读回滚脚本假装覆盖。|
|39. 第八阶段前置|先补齐第七阶段实现缺口和界面/真实管理员/MFA验收，再解决密钥轮换和NOWPayments409/真实接口/商户资格/交易验证等；用户明确下一阶段指令之前不执行第八阶段、不打开正式交易。|

## 发布基线与数据保护

- 正式前端基线：source 68639d86e9e471595f9b68cf98e70436d8d55010，gh-pages 00abe76ef14ca791824329ce5959d54d138d8de3。
- 数据库发布前快照：zb_release_snapshots.release_key=before-operations7-20261202，保存现有命令定义、核心模式、价格/账户哈希；不是完整物理数据库备份，不能宣称已有PITR恢复演练。
- 正式价格：基金19.9/399，估值14.9/299，宏观12.9/259，个人9.9/199，会员79.9/30天USDT；基础和第一讲固定免费。数据库全部商品行哈希与发布前一致。
- 安全审查现有提示：[Supabase泄漏密码保护说明](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection)。本次未擅自开启付费服务。
- 私有课程全文检查：43课程、818知识单元、1106表格、1394公式、186工具，issues=[]。正文没有写入公开dist或Git仓库。

## 新增及修改文件

- `.github/workflows/pages.yml`
- `dist/access-client.js`
- `dist/account-admin.js`
- `dist/account-center.js`
- `dist/admin.html`
- `dist/admin.js`
- `dist/announcements.js`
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
- `dist/fulfillment-model.js`
- `dist/fulfillment-page.js`
- `dist/index.html`
- `dist/inline-labs.js`
- `dist/internal-access-admin.js`
- `dist/notifications/index.html`
- `dist/operations-entry.js`
- `dist/operations-model.js`
- `dist/operations-page.js`
- `dist/operations.css`
- `dist/operations.html`
- `dist/order-model.js`
- `dist/order-page.js`
- `dist/order/index.html`
- `dist/orders/index.html`
- `dist/payment-model.js`
- `dist/payment-page.js`
- `dist/payment/index.html`
- `dist/platform.js`
- `dist/pricing-display.js`
- `dist/pricing/index.html`
- `dist/public-course-links.js`
- `dist/public-reader.js`
- `dist/public-tool-models.js`
- `dist/public-tools.js`
- `dist/purchases/index.html`
- `dist/result/index.html`
- `docs/OPERATIONS-STAGE7-ACCEPTANCE-2026-12-02.md`
- `package.json`
- `scripts/build-public.mjs`
- `scripts/verify-public.mjs`
- `server/operations-api.mjs`
- `server/operations-index.ts`
- `server/operations-stage7-cutover.sql`
- `server/operations-stage7-foundations-fix.sql`
- `server/operations-stage7-reports-notices.sql`
- `server/operations-stage7-rollback.sql`
- `server/operations-stage7.sql`
- `tests/operations-business-stage7.test.mjs`
- `tests/operations-dom-stage7.test.mjs`
- `tests/operations-stage7.test.mjs`
- `tests/operations-ui-stage7.test.mjs`

## 生产补充发布待确认

自动审批拒绝了 `server/operations-stage7-reports-notices.sql`，理由是它持久替换生产管理员命令/统计函数，而审批认为当前授权只覆盖只读部分。没有通过execute_sql、改名迁移或其他方式绕过。该文件以及对应operations-api.mjs v3只保存在Git，待用户明确批准该增量后再应用。即使批准，这次增量也不应用operations-stage7-cutover.sql，不修改read_only、不开放交易、不执行任何资金转移。

新增只读发布文件：`server/operations-stage7-readonly-reports.sql`、`server/operations-readonly-api.mjs`、`server/operations-readonly-index.ts`、`tests/operations-readonly-stage7.test.mjs`、`tests/operations-readonly-api-stage7.test.mjs`。已更新客户端查询路由、全量测试命令、验收记录及回滚权限清单。
