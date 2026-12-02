# 戊戌第七阶段开发及部分发布验收记录（2026-12-02）

结论：部分完成，不能标记为第七阶段整体通过。新增只读数据库结构及受保护查询接口已发布；新版界面、管理写操作、旧接口权限切换尚未发布。正式下单、支付、自动授权、会员续费和资金退款继续关闭。未进入第八阶段。

核心课程采用用户最后明确确认的“专业个人投资者与长期财富管理实战课程”；基金经理课程保留独立课程及19.9/399 USDT价格。本次没有重命名课程或更改既定价格。

| 验收项目 | 实际结果与状态 |
|---|---|
|1. 前六阶段前置验收|商品目录、权限、第三阶段界面、订单与快照、第五/六阶段隔离测试均有现有代码与测试。真实支付未验收：NOWPayments初始IPN验签通过但返回409，原因未进一步确认；真实到账、生产授权、真实续费不得标记完成。因此只允许本次隔离开发与只读部分发布。|
|2. 本阶段实际开发|新增统一运营界面、服务端查询及管理命令、12项权限、审计、价格历史、内部备注、退款审核、公告登记、草稿登记、统计与CSV导出。可执行管理命令在隔离数据库测试，生产保持read_only。不能将代码完成等同于全部业务上线。|
|3. 后台地址|现有 https://wuxufinance.github.io/wuxufinance/admin.html 保留。新界面目标 operations.html 已写入源代码，尚未部署至gh-pages，不能宣称该新地址已可用。API为项目functions/v1/operations-service，已ACTIVE v2。|
|4. 管理员认证权限|Auth服务核验token的真实用户，绑定sub及session_id，数据库实时检查会话、账户状态、admin角色和逐项权限。普通/内部身份不自动获得管理权限。新权限仅作用新接口；旧接口统一权限切换在待验收脚本，未应用，不能宣称旧后台已全部完成分权。高风险新操作需要密码重新认证、原因、确认、UUID请求及版本校验；临时会话局部退出。|
|5. 仪表盘|真实数据库聚合用户、课程、会员、订单、付款、任务、零销售、未知费用等；源代码已实现，SQL已在正式库只读验证。新前端浏览器实测未通过。|
|6. 用户管理|分页、搜索、状态及日期/结构化筛选接口；UI基本搜索/状态/用户ID、详情和关联记录。账户限制/恢复及角色操作隔离测试通过，生产新写操作关闭。高级筛选UI仍待补齐，真实管理员登录查询未实测。|
|7. 内部账户|身份独立于授权，单讲/整套/全站、起止时间、长期、显式撤销；取消身份不会暗中撤销授权，必须逐条确认。测试未计入商业销售，生产未改动真实用户。|
|8. 课程讲次|五体系、真实发布数、核心标记、讲次元数据、单元与题数、草稿登记。基础旧数据缺少series时归一为foundations，正式SQL复查40基础+2试听+1付费=43。完整课程发布校验、资源关联编辑及新旧课程编辑流程接续尚未完成，不允许执行待验收切换脚本。原富文本编辑器保留。|
|9. 商品管理|查询、启用/停用、名称简介、合法讲次商品同步命令；正式写关闭。三个商品类型沿用真实数据，无购物车或其他会员。新建任意商品入口未提供，合法讲次复用同步函数。|
|10. 价格管理|精确整数六位USDT、版本检查、历史追加、操作人原因、免费边界；隔离库测试负数/小数原子值/旧版本被拒绝。旧订单199保持不变，新订单使用测试新价201，真实价格未变。修改整套商品的单讲参考价联动及未来讲次定价工作流尚待专门验收，不能开放该能力。|
|11. 会员|商业会员、到期、7日内到期及开通/续费历史查询；不提供直接延长商业期限的命令。内部授权分开。正式续费关闭。完整续费率、流失队列统计尚未实现，不编造结果。|
|12. 订单|正式订单查询、快照及状态；合法待付取消命令复用第四阶段。有效期仍30分钟。新UI关联链路与全部高级筛选未完成实测；不能修改金额或伪造付款。|
|13. 支付|仅TRC20/ERC20；只读请求、金额、费用、地址、交易事件和最终性。生产没有请求，不展示虚假记录。服务商未通过真实到账验收。|
|14. 支付异常|真实异常表查询、内部备注、重新核验待核对说明。生产重新核验不执行、不改到账结果；真实服务商补偿查询连接尚未完成。|
|15. 权限|商业/内部/手工来源区分；商业权益撤销通过新内部撤销命令被拒绝。第六阶段权益表保护继续有效；实际用户权益未变。|
|16. 授权补偿|隔离模式可调用第六阶段受控排队逻辑；生产工作器仍off，只记录待核对说明，不授予权益。第六阶段完整重试/事务/幂等测试保留；本阶段没有生产补偿验收。|
|17. 退款审核|登记、pending→reviewing→approved→awaiting_execution或拒绝，非法completed被拒绝。隔离测试审批不移动资金、不撤销已购权限。真实退款执行/完成状态不存在管理员普通编辑入口。退款累计额度、超额款专项退款工作流仍须完善后才能生产开放。|
|18. 经营统计|UTC日期范围、用户增长、销售结构、课程金额、网络、订单状态、异常、任务。仅live购买/支付；模拟购买不计收款。完整经营指标、全量图表与会计统计尚未完成。|
|19. 财务口径|正式销售收款使用已产生商业购买的订单快照金额；退款仅有核实依据的应用记录；商户费用缺失返回null，净收款null。超额独立统计。不能将此窄口径等同于完整到账总账、会计收入或利润；未匹配资金总账和全部退款会计口径待完善。未提供USDT法币估值。|
|20. 图表|订单、商品结构、会员类型、支付异常、任务状态的真实值条形展示；增长/销售趋势、课程/网络比较提供表格。其余要求图表尚未实现，不能宣称全部图表完成。|
|21. 导出|受控500行、筛选/偏移、重新认证、审计，个人信息额外export_pii权限；防CSV公式注入和引号/换行破坏。模拟测试通过。正式合法管理员实际下载未验证。无完整业务大批量导出。|
|22. 通知|公告登记、适用范围、发布标志、现有真实业务通知查询。公告到用户端投递、定时提醒调度尚未整合；不能将published字段等同于已投递。SMTP未配置、没有发送邮件。|
|23. 任务日志|现有授权任务、回调处理结果、登录日志和新处理说明的安全投影；没有导出原始回调或密钥。所有任务类型的统一关联运行日志尚未完整实现。|
|24. 审计|新管理成功操作记录前后状态、原因、actor/session/request、结果及时间；失败写入既有脱敏安全日志；导出记录行数/范围。审计/价格/备注禁止更新删除。声明365天最少保留策略，未建立自动清除任务。旧操作继续其原审计，统一历史关联尚待整合。|
|25. 配置|只读展示订单/支付/授权真实开关及固定规则；品牌/维护说明登记命令和紧急停止命令已编码，生产管理写关闭。没有开启正式收款命令，也不能提交任意settings键或密钥。配置与公开站点展示联动未完成。|
|26. 正式关闭验证|orders_stage4.enabled=false；payments_stage5.mode=off；fulfillment_stage6.mode=off；operations_stage7.mode=read_only。正式订单、支付、购买、退款审核记录均0。|
|27. 迁移|20261202180020_operations_stage7_read_only；20261202180200_operations_stage7_foundation_metadata。后者修正旧基础课series缺省的统计归属，没有改变正文。operations-stage7-cutover.sql未执行；它会退休旧管理命令，因此必须先完成课程编辑接续及浏览器验收。|
|28. RLS与服务端|7个新增表均RLS开启，anon/authenticated无直接表权限；新RPC无浏览器执行权限。函数SECURITY INVOKER、search_path空、安全投影及绑定查询参数。Edge verify_jwt=false由函数自行调用Auth验证，未登录线上401。生产真实管理员成功会话未验证。|
|29. 环境隔离|PGlite和本地独立PostgreSQL测试，合成用户/交易，不在生产造单。真实PG8连接测试价格版本和相同请求并发各仅一次提交。生产read_only从数据库拒绝管理写，不是仅隐藏按钮。|
|30. 文件清单|见本文件下方完整清单。旧用户端改动主要为一致的缓存版本标识；新增MFA会话接收只影响认证流程，不提供客户端角色依据。|
|31. Git|开发前main cc991c618bf8033eedbf0bcece394f85738d9979；代码提交编号待提交后补充至发布说明。|
|32. 部署|数据库只读增量和operations-service v2已发布；新界面及cutover未部署。gh-pages仍00abe76ef14ca791824329ce5959d54d138d8de3（第六阶段），不能宣称第七阶段前端已上线。|
|33. 用户端回归|线上43目录、42免费、付费正文锁定，付费实验/工具/下载403，匿名个人/管理员接口401，三个公开工具、免费Excel ZIP和评分4/12正常；本地完整既有测试及课程审计复跑。真实注册登录、管理员会话和移动浏览器本轮未实测。|
|34. 后台测试|92项数据库边界、16项业务隔离（另8真实连接版本18项）、30项模型/API安全、10项DOM集成测试。DOM不等于浏览器；MFA真实绑定/验证、桌面平板手机与弹窗实测均未通过验收。完整npm test及CI状态以随后的提交验证记录为准。|
|35. 未完成原因|浏览器先报预览连接拒绝，继而URL安全策略禁止继续控制，停止该路径；因此不能验证界面、真实管理员MFA或完整发布。另有真实服务商未验收、经营指标/图表、公告投递、课程编辑接续、退款累计限额及高级筛选等实现缺口，不能仅归因于浏览器。|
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

- `dist/operations-entry.js`
- `dist/operations-model.js`
- `dist/operations-page.js`
- `dist/operations.css`
- `dist/operations.html`
- `server/operations-api.mjs`
- `server/operations-index.ts`
- `server/operations-stage7-cutover.sql`
- `server/operations-stage7-foundations-fix.sql`
- `server/operations-stage7-rollback.sql`
- `server/operations-stage7.sql`
- `tests/operations-business-stage7.test.mjs`
- `tests/operations-dom-stage7.test.mjs`
- `tests/operations-stage7.test.mjs`
- `tests/operations-ui-stage7.test.mjs`
- `.github/workflows/pages.yml`
- `dist/access-client.js`
- `dist/account-admin.js`
- `dist/account-center.js`
- `dist/admin.html`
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
- `dist/fulfillment-model.js`
- `dist/fulfillment-page.js`
- `dist/index.html`
- `dist/inline-labs.js`
- `dist/internal-access-admin.js`
- `dist/notifications/index.html`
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
- `package.json`
- `scripts/build-public.mjs`
- `scripts/verify-public.mjs`
